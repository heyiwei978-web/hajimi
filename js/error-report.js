// 前端报错上报（2026-11-18），发送到 /api/login-log?feed=errors。构建时由 scripts/error-reporter.mjs 注入所有页面 <head> 的最前面。
// 只发送固定错误类别、公开页面或脚本的一级名称与行列号。
// 异常正文、异步拒绝原因及调用栈都可能含输入内容，不读取它们。
(function () {
  'use strict';
  var MAX_PER_PAGE = 5, sent = 0, seen = {};
  var origin = location.origin;
  function localPath(url) {
    if (!url) return '';
    try {
      var u = new URL(url, location.href);
      return u.origin === origin ? u.pathname : '';
    } catch (e) { return ''; }
  }
  function publicPath(path) {
    if (!path) return '';
    if (path === '/') return path;
    var match = path.match(/^\/(?:admin|api|app|bl|classification|clinical|duty|duty-orders|ecg|error-report|home|index|labs|library|materials|materials-books|materials-library|note|pathway|personal|search|study|tools|writer)(?:\.(?:js|css|html))?(?=\/|$)/);
    return match ? match[0] : '';
  }
  function position(value) {
    return Number.isInteger(value) && value >= 0 && value < 10000000 ? value : 0;
  }
  function report(kind, message, file, line, column) {
    if (sent >= MAX_PER_PAGE) return;
    var entry = {kind: kind, message: message, file: publicPath(file), line: position(line), column: position(column), page: publicPath(location.pathname)};
    var key = entry.kind + '|' + entry.message + '|' + entry.file + '|' + entry.line;
    if (seen[key]) return;
    seen[key] = 1; sent++;
    try {
      fetch('/api/login-log?feed=errors', {
        // 同源请求默认会附带完整来源地址，仍可能送出页面查询条件。
        method: 'POST', keepalive: true, credentials: 'omit', referrerPolicy: 'origin',
        headers: {'Content-Type': 'application/json', 'X-Hajimi-Report': '1'},
        body: JSON.stringify(entry)
      }).catch(function () {});
    } catch (e) {}
  }
  window.addEventListener('error', function (event) {
    // 资源加载失败（图片、脚本、样式）没有 message，只标识可公开的资源。
    var target = event.target;
    if (target && target !== window && (target.src || target.href)) {
      var path = localPath(target.src || target.href);
      if (path) report('resource', 'Resource load failed', path, 0, 0);
      return;
    }
    // 跨域脚本只给出 "Script error."，没有可用信息；只记录本站脚本。
    var script = localPath(event.filename);
    if (script) report('error', 'Error', script, event.lineno, event.colno);
  }, true);
  window.addEventListener('unhandledrejection', function () {
    report('rejection', 'Promise rejected', '', 0, 0);
  });
})();
