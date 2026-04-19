const fs = require('fs');

async function test() {
  const loadRes = await fetch('http://localhost:3001/api/project/load', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectPath: 'd:/codebrain_backend/test-target/src' })
  });
  console.log('Load status:', loadRes.status);
  
  const perspectives = ['apiContract', 'security', 'temporal'];
  
  const results = {};
  
  for (const p of perspectives) {
    const res = await fetch('http://localhost:3001/api/perspectives/' + p);
    const data = await res.json();
    results[p] = {
      nodes: data.nodes ? data.nodes.length : 0,
      stats: data.stats || {},
    };
  }
  
  console.log(JSON.stringify(results, null, 2));
}
test();
