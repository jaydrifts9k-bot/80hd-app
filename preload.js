const { contextBridge, ipcRenderer } = require('electron');

const call = async (name, ...args) => {
  const r = await ipcRenderer.invoke(name, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

contextBridge.exposeInMainWorld('hd', {
  call,
  on: (ch, fn) => ipcRenderer.on(ch, (_e, v) => fn(v)),
});
