const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('tars',Object.freeze({
 status:()=>ipcRenderer.invoke('product:status'),
 prepareNetwork:()=>ipcRenderer.invoke('network:prepare'),
 networkStatus:()=>ipcRenderer.invoke('network:status'),
 loginNetwork:()=>ipcRenderer.invoke('network:login'),
 stopNetwork:()=>ipcRenderer.invoke('network:stop'),
 openAuthentication:url=>ipcRenderer.invoke('network:open-auth',url)
}));
