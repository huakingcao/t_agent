const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('tars',Object.freeze({
 status:()=>ipcRenderer.invoke('product:status'),
 prepareNetwork:()=>ipcRenderer.invoke('network:prepare'),
 networkStatus:()=>ipcRenderer.invoke('network:status'),
 loginNetwork:()=>ipcRenderer.invoke('network:login'),
 stopNetwork:()=>ipcRenderer.invoke('network:stop'),
 openAuthentication:url=>ipcRenderer.invoke('network:open-auth',url),
 startWorkstation:()=>ipcRenderer.invoke('host:start'),
 stopWorkstation:()=>ipcRenderer.invoke('host:stop'),
 restartWorkstation:()=>ipcRenderer.invoke('host:restart'),
 workstationStatus:()=>ipcRenderer.invoke('host:status'),
 configureWorkstation:value=>ipcRenderer.invoke('host:configure',value),
 workstationPairingKey:()=>ipcRenderer.invoke('host:pairing'),
 workstationRequest:value=>ipcRenderer.invoke('host:request',value),
 createWorkstationTask:value=>ipcRenderer.invoke('host:create-task',value),
 workstationTaskReceipt:release=>ipcRenderer.invoke('host:task-receipt',release)
}));
