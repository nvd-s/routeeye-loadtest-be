// Dashboard load-testing commands are intentionally disabled while citizen APIs are the focus.
// All original commands are preserved in package.json:_disabledDashboardScripts.
console.error('Dashboard load testing is disabled for now. Use npm run load:citizen (or load:citizen:cloud). Original dashboard scripts and results are preserved.');
process.exitCode = 1;
