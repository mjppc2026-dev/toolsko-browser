'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('toolsko',Object.freeze({command:(type,arg)=>ipcRenderer.invoke('browser:command',type,arg),subscribe:callback=>{const handler=(_e,data)=>callback(data);ipcRenderer.on('browser:state',handler);return()=>ipcRenderer.removeListener('browser:state',handler);},onFocus:callback=>{const handler=()=>callback();ipcRenderer.on('browser:focus',handler);return()=>ipcRenderer.removeListener('browser:focus',handler);}}));
