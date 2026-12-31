import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { Agent } from "../src/agent.js";
import { estimateCost } from "../src/models.js";

const usage = { input_tokens: 1000, output_tokens: 100 };
const toolCall = (id, input = {}) => ({ type: "tool_use", id, name: "echo", input });
const reply = (stop_reason, ...content) => ({ stop_reason, content, usage });
const text = (value) => ({ type: "text", text: value });

/** An agent whose Claude is replaced by a fixed list of replies. */
function setup(replies, options = {}) {
  const requests = [];
  const ran = [];
  const client = {
    beta: {
      messages: {
        stream(body) {
          requests.push(structuredClone(body));
          return {
            on() {},
            async finalMessage() {
              const next = replies.shift();
              if (next instanceof Error) throw next;
              return next;
            },
          };
        },
      },
    },
  };
  const echo = {
    definition: { name: "echo", description: "", input_schema: { type: "object" } },
    schema: z.object({ say: z.string() }),
    async run({ say }) {
      ran.push(say);
      options.onRun?.();
      if (say === "boom") throw new Error("it broke");
      return say;
    },
  };
  const agent = new Agent({
    client,
    model: options.model ?? "claude-opus-5-6",
    tools: [echo],
    costPause: options.costPause ?? 100,
    ui: { onText() {}, onReset() {}, onStep() {}, onCost() {}, confirmCost: async () => options.keepGoing ?? true },
  });
  return { agent, requests, ran };
}
const signal = new AbortController().signal;

test("runs tools and returns every result in one message", async () => {
  const { agent, requests, ran } = setup([
    reply("tool_use", toolCall("a", { say: "one" }), toolCall("b", { say: "boom" })),
    reply("end_turn", text("finished")),
  ]);
  assert.equal(await agent.run("go", signal), "done");
  assert.deepEqual(ran, ["one", "boom"]);
  const results = requests[1].messages.at(-1).content;
  assert.deepEqual(results.map((r) => [r.tool_use_id, r.content, r.is_error ?? false]), [["a", "one", false], ["b", "it broke", true]]);
});

test("wrong tool input is refused, not run", async () => {
  const { agent, requests, ran } = setup([reply("tool_use", toolCall("a", { say: 5 })), reply("end_turn", text("ok"))]);
  await agent.run("go", signal);
  assert.deepEqual(ran, []);
  assert.equal(requests[1].messages.at(-1).content[0].is_error, true);
});

test("tool calls in a reply that was cut short never run", async () => {
  for (const reason of ["refusal", "max_tokens"]) {
    const { agent, ran } = setup([reply(reason, toolCall("a", { say: "one" }))]);
    assert.equal(await agent.run("go", signal), reason);
    assert.deepEqual(ran, []);
    assert.equal(agent.messages.length, 1);
  }
});

test("Stop skips the remaining tools but still answers each call", async () => {
  const stop = new AbortController();
  const { agent, ran } = setup([reply("tool_use", toolCall("a", { say: "one" }), toolCall("b", { say: "two" }))], { onRun: () => stop.abort() });
  assert.equal(await agent.run("go", stop.signal), "stopped");
  assert.deepEqual(ran, ["one"]);
  assert.equal(agent.messages.at(-1).content.length, 2);
});

test("history is only ever added to", async () => {
  const { agent, requests } = setup([reply("tool_use", toolCall("a", { say: "x" })), reply("end_turn", text("1")), reply("end_turn", text("2"))]);
  await agent.run("first", signal);
  await agent.run("second", signal);
  for (let i = 1; i < requests.length; i++) {
    const before = requests[i - 1].messages;
    assert.deepEqual(requests[i].messages.slice(0, before.length), before);
  }
});

test("asks before passing the cost limit, and stops on no", async () => {
  const { agent, requests } = setup([reply("tool_use", toolCall("a", { say: "x" })), reply("end_turn", text("1"))], { costPause: 0.001, keepGoing: false });
  assert.equal(await agent.run("go", signal), "cost");
  assert.equal(requests.length, 1);
});

test("retries a dropped connection, then gives up", async () => {
  const drop = () => new Error("connection lost");
  assert.equal(await setup([drop(), drop(), reply("end_turn", text("ok"))]).agent.run("go", signal), "done");
  await assert.rejects(setup([drop(), drop(), drop()]).agent.run("go", signal), /connection lost/);
});

test("a run that never finishes stops after 25 steps", async () => {
  const { agent, requests } = setup(Array.from({ length: 30 }, (_, i) => reply("tool_use", toolCall(`t${i}`, { say: "x" }))));
  assert.equal(await agent.run("go", signal), "steps");
  assert.equal(requests.length, 25);
});

test("cost estimates follow the price list", () => {
  assert.equal(estimateCost("claude-opus-5-6", { input_tokens: 1_000_000, output_tokens: 1_000_000 }), 24);
  assert.equal(estimateCost("claude-haiku-5-5", { input_tokens: 100_000, output_tokens: 0 }), 0.01);
  assert.equal(estimateCost("claude-haiku-5-5", { input_tokens: 200_000, output_tokens: 0 }), 0.1);
});
