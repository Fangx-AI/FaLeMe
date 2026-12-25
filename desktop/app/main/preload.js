// 预加载：只暴露窗口控制与平台信息，不开放 Node 能力
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dyWin', {
  isElectron: true,
  min: () => ipcRenderer.invoke('win:min'),
  max: () => ipcRenderer.invoke('win:max'),
  close: () => ipcRenderer.invoke('win:close'),
  state: () => ipcRenderer.invoke('win:state'),
  batch: {
    review: id=>ipcRenderer.invoke('bjh:review',id),
    start: payload=>ipcRenderer.invoke('bjh:start',payload),
    stop: ()=>ipcRenderer.invoke('bjh:stop'),
    status: ()=>ipcRenderer.invoke('bjh:status')
  },
  sohuBatch: {
    review: id=>ipcRenderer.invoke('sohu:review',id),
    start: payload=>ipcRenderer.invoke('sohu:start',payload),
    stop: ()=>ipcRenderer.invoke('sohu:stop'),
    status: ()=>ipcRenderer.invoke('sohu:status')
  },
  release:{
    seriesInspect:()=>ipcRenderer.invoke('bridge:seriesInspect'),
    seriesStart:v=>ipcRenderer.invoke('bridge:seriesStart',v),
    seriesStatus:()=>ipcRenderer.invoke('bridge:seriesStatus'),
    seriesHalt:v=>ipcRenderer.invoke('bridge:seriesHalt',v),
    onSeriesNotice:fn=>{ipcRenderer.on('series:notice',(_e,msg)=>fn(String(msg)))},
    pick:k=>ipcRenderer.invoke('bridge:selectMedia',k),
    prepare:v=>ipcRenderer.invoke('bridge:prepareRelease',v),
    status:()=>ipcRenderer.invoke('bridge:releaseStatus'),
    commit:v=>ipcRenderer.invoke('bridge:commitRelease',v),
    show:id=>ipcRenderer.invoke('bridge:viewRelease',id),
    stop:()=>ipcRenderer.invoke('bridge:cancelRelease'),
    review:id=>ipcRenderer.invoke('bridge:reviewRelease',id),
    mark:id=>ipcRenderer.invoke('bridge:markRelease',id)
  },
  bridge: {
    status: v=>ipcRenderer.invoke('bridge:status',v),
    pick: v=>ipcRenderer.invoke('bridge:pick',v),
    start: v=>ipcRenderer.invoke('bridge:start',v),
    stop: v=>ipcRenderer.invoke('bridge:stop',v),
    show: v=>ipcRenderer.invoke('bridge:show',v)
  },
  dualBatch: {
    review: id=>ipcRenderer.invoke('dual:review',id),
    start: payload=>ipcRenderer.invoke('dual:start',payload),
    stop: ()=>ipcRenderer.invoke('dual:stop'),
    status: ()=>ipcRenderer.invoke('dual:status')
  },
  embed: {
    show: (payload) => ipcRenderer.invoke('embed:show', payload),
    hide: (payload) => ipcRenderer.invoke('embed:hide', payload),
    publishArticle: (payload) => ipcRenderer.invoke('embed:publishArticle', payload),
    move: (payload) => ipcRenderer.invoke('embed:move', payload),
    hideLogin: () => ipcRenderer.invoke('embed:hideLogin'),
    nav: (payload) => ipcRenderer.invoke('embed:nav', payload),
    clear: (id) => ipcRenderer.invoke('embed:clear', id),
    releaseTab: (id) => ipcRenderer.invoke('embed:releaseTab', id),
    destroy: (id) => ipcRenderer.invoke('embed:destroy', id),
    onUrl: (fn) => {
      const listener = (_event, payload) => { try { fn(payload); } catch (e) {} };
      ipcRenderer.on('embed:url', listener);
      return () => ipcRenderer.removeListener('embed:url', listener);
    },
    onResize: (fn) => {
      const listener = () => { try { fn(); } catch (e) {} };
      ipcRenderer.on('embed:resize', listener);
      return () => ipcRenderer.removeListener('embed:resize', listener);
    },
    onFail: (fn) => {
      const listener = (_event, payload) => { try { fn(payload); } catch (e) {} };
      ipcRenderer.on('embed:fail', listener);
      return () => ipcRenderer.removeListener('embed:fail', listener);
    },
    onReady: (fn) => {
      const listener = (_event, payload) => { try { fn(payload); } catch (e) {} };
      ipcRenderer.on('embed:ready', listener);
      return () => ipcRenderer.removeListener('embed:ready', listener);
    },
    onArticle: (fn) => {
      const listener = (_event, payload) => { try { fn(payload); } catch (e) {} };
      ipcRenderer.on('embed:article', listener);
      return () => ipcRenderer.removeListener('embed:article', listener);
    },
  },
});
