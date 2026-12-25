'use strict';
function blocked(){throw Error('发了么仅使用直连，代理功能已关闭')}
module.exports={selfCheck:blocked,testProxy:blocked,startFakeProxy:blocked};
