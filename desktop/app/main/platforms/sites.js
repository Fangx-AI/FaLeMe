'use strict';

// 只接入官方创作者后台的登录页。这些平台先记住登录态，不提供自动发布。
function loginOnly(spec) {
  return {
    key: spec.key,
    label: spec.label,
    cookieKeys: spec.cookieKeys || [],
    homeUrl: spec.homeUrl,
    loginUrl: spec.loginUrl,
    publishUrl: '',
    loginOnly: true,
    async upload() { throw new Error('这个平台目前只支持登录，还不能自动发布'); },
    async fillForm() { throw new Error('这个平台目前只支持登录，还不能自动发布'); },
    async submit() { throw new Error('这个平台目前只支持登录，还不能自动发布'); },
  };
}

const LIST = [
  loginOnly({
    key: 'wechat', label: '微信公众号',
    loginUrl: 'https://mp.weixin.qq.com/cgi-bin/loginpage',
    homeUrl: 'https://mp.weixin.qq.com/cgi-bin/home',
    cookieKeys: ['slave_sid', 'slave_user', 'data_ticket'],
  }),
  loginOnly({
    key: 'bili', label: '哔哩哔哩',
    loginUrl: 'https://passport.bilibili.com/login?gourl=https%3A%2F%2Fmember.bilibili.com%2Fplatform%2Fhome',
    homeUrl: 'https://member.bilibili.com/platform/home',
    cookieKeys: ['SESSDATA', 'DedeUserID'],
  }),
  loginOnly({
    key: 'sph', label: '微信视频号',
    loginUrl: 'https://channels.weixin.qq.com/login.html',
    homeUrl: 'https://channels.weixin.qq.com/platform/home',
    cookieKeys: ['sessionid', 'wxuin'],
  }),
  loginOnly({
    key: 'qy', label: '企微',
    loginUrl: 'https://work.weixin.qq.com/wework_admin/loginpage_wx',
    homeUrl: 'https://work.weixin.qq.com/wework_admin/frame',
    cookieKeys: ['wwrtx.sid', 'wwrtx.vst'],
  }),
  loginOnly({
    key: 'kuaishou', label: '快手',
    loginUrl: 'https://passport.kuaishou.com/pc/account/login/?sid=kuaishou.web.cp.api&callback=https%3A%2F%2Fcp.kuaishou.com%2F',
    homeUrl: 'https://cp.kuaishou.com/profile',
    cookieKeys: ['userId', 'kuaishou.server.web_st', 'passToken'],
  }),
  loginOnly({
    key: 'baijiahao', label: '百家号',
    loginUrl: 'https://baijiahao.baidu.com/builder/theme/bjh/login',
    homeUrl: 'https://baijiahao.baidu.com/builder/rc/home',
    cookieKeys: ['BDUSS'],
  }),
  loginOnly({
    key: 'om', label: '企鹅号',
    loginUrl: 'https://om.qq.com/userAuth/index',
    homeUrl: 'https://om.qq.com/main',
    cookieKeys: ['uin', 'p_skey', 'skey'],
  }),
  loginOnly({
    key: 'toutiao', label: '头条号',
    loginUrl: 'https://mp.toutiao.com/login/',
    homeUrl: 'https://mp.toutiao.com/profile_v4/index',
    cookieKeys: ['sessionid', 'sid_tt', 'uid_tt'],
  }),
  loginOnly({
    key: 'weibo', label: '微博',
    loginUrl: 'https://passport.weibo.com/sso/signin',
    homeUrl: 'https://weibo.com/',
    cookieKeys: ['SUB', 'SUBP'],
  }),
  loginOnly({
    key: 'zhihu', label: '知乎',
    loginUrl: 'https://www.zhihu.com/signin',
    homeUrl: 'https://www.zhihu.com/',
    cookieKeys: ['z_c0'],
  }),
  loginOnly({
    key: 'sohu', label: '搜狐号',
    loginUrl: 'https://mp.sohu.com/mpfe/v4/login',
    homeUrl: 'https://mp.sohu.com/mpfe/v4/contentManagement/first/page',
    cookieKeys: ['ppinf', 'pprid'],
  }),
  loginOnly({
    key: 'jianshu', label: '简书号',
    loginUrl: 'https://www.jianshu.com/sign_in',
    homeUrl: 'https://www.jianshu.com/writer',
    cookieKeys: ['remember_user_token'],
  }),
  loginOnly({
    key: 'yiche', label: '易车号',
    loginUrl: 'https://i.yiche.com/authenservice/login.html?returnurl=https%3A%2F%2Fmp.yiche.com%2F',
    homeUrl: 'https://mp.yiche.com/',
    cookieKeys: [],
  }),
  loginOnly({
    key: 'netease', label: '网易号',
    loginUrl: 'https://mp.163.com/login.html',
    homeUrl: require('../netease-identity').HOME,
    cookieKeys: ['NTES_SESS', 'S_INFO'],
  }),
  loginOnly({
    key: 'dayu', label: '大鱼号',
    loginUrl: 'https://mp.dayu.com/',
    homeUrl: 'https://mp.dayu.com/dashboard/index',
    cookieKeys: [],
  }),
  loginOnly({
    key: 'yidian', label: '一点号',
    loginUrl: 'https://mp.yidianzixun.com/login',
    homeUrl: 'https://mp.yidianzixun.com/',
    cookieKeys: [],
  }),
  loginOnly({
    key: 'xueqiu', label: '雪球号',
    loginUrl: 'https://xueqiu.com/account/login',
    homeUrl: 'https://mp.xueqiu.com/',
    cookieKeys: ['xq_a_token', 'xq_is_login'],
  }),
];

const ALL = {};
LIST.forEach((a) => { ALL[a.key] = a; });

module.exports = { ALL, LIST };
