async function test() {
  console.log('--- Phase 1: Load Multi-repo ---');
  const loadRes = await fetch('http://localhost:3001/api/project/load', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectPaths: ['d:/codebrain_frontend/src', 'd:/codebrain_backend/src/routes'] })
  });
  console.log('Load status:', loadRes.status);

  console.log('\n--- Phase 2: Test Auditor Report ---');
  const r = await fetch('http://localhost:3001/api/report/generate');
  console.log('Report generated status:', r.status);
  if (r.status === 200) {
    const html = await r.text();
    console.log('HTML Length:', html.length);
    if (html.includes('CodeBrain Codebase Health Report')) {
      console.log('HTML content verified.');
    }
  }

  console.log('\n--- Phase 3: Check API Contracts (AST) ---');
  const apiR = await fetch('http://localhost:3001/api/perspectives/apiContract');
  const d = await apiR.json();
  console.log('Total Endpoints found:', d.metadata.totalEndpoints);
  console.log('Total Callers found:', d.metadata.totalCallers);
  console.log('Matched Contracts:', d.metadata.matchedContracts);

  if (d.metadata.matchedContracts > 0) {
    console.log('Matched Samples:');
    d.edges.filter(e => e.type === 'api-call').slice(0, 3).forEach(e => {
      console.log(`  ${e.source} -> ${e.target} (${e.method} ${e.path})`);
    });
  }
}
test();
