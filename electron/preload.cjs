const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('sevenSundayDesktop', {
  platform: process.platform,
  arch: process.arch,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  },
});
