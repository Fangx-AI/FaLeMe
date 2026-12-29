'use strict';
// Public article pages cannot attest the signed-in creator. Keep the legacy
// parser entry point inert for older callers; there is no network fallback.
function articleLikes(){return {unsupported:true}}
module.exports={articleLikes};
