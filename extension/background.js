chrome.action.onClicked.addListener(e=>{chrome.sidePanel.open({windowId:e.windowId}),chrome.runtime.sendMessage({type:"tab-granted"}).catch(()=>{})});
