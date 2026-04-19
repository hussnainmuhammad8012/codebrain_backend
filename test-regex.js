const fs = require('fs');
const code = fs.readFileSync('d:/codebrain_backend/test-target/src/routes/v1/user.route.js', 'utf8');

const CHAINED_ROUTE_PATTERN = /\.route\s*\(\s*['"`]([^'"`]+)['"`]\s*\)([\s\S]*?)(?=;|\.route|router|$)/gi;
console.log('Testing...');
const chainRegex = new RegExp(CHAINED_ROUTE_PATTERN.source, CHAINED_ROUTE_PATTERN.flags);
let chainMatch;
while ((chainMatch = chainRegex.exec(code)) !== null) {
  console.log('Path:', chainMatch[1]);
  console.log('Block:', chainMatch[2]);
  const methodRegex = /\.(get|post|put|patch|delete)\s*\(\s*([^)]*)\)/gi;
  let methodMatch;
  while ((methodMatch = methodRegex.exec(chainMatch[2])) !== null) {
    console.log('-> Method:', methodMatch[1]);
  }
}
