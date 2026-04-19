/**
 * C# Parser — regex-based.
 * Handles using directives, class/struct/interface/enum, methods.
 */

function parseCSharpFile(code, filePath, projectRoot) {
  const imports = [];
  const exports = [];
  const functions = [];
  const classes = [];
  const lines = code.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith('//')) continue;

    // using directives
    const usingMatch = line.match(/^using\s+(?:static\s+)?([A-Za-z0-9_.]+)\s*;/);
    if (usingMatch) {
      imports.push({ source: usingMatch[1], resolvedPath: null, type: 'static', specifiers: [] });
      continue;
    }

    // class, struct, interface, enum, record
    const classMatch = line.match(/^(?:public\s+|internal\s+|private\s+|protected\s+)?(?:abstract\s+|sealed\s+|static\s+|partial\s+)?(?:class|struct|interface|enum|record)\s+(\w+)/);
    if (classMatch) {
      classes.push({ name: classMatch[1], startLine: i + 1, endLine: i + 1 });
      if (line.includes('public') || line.includes('internal')) {
        exports.push({ name: classMatch[1], type: 'named', kind: 'class' });
      }
      continue;
    }

    // Methods: public async Task<bool> DoThing(string arg, int count)
    const methodMatch = line.match(/^(?:public\s+|private\s+|protected\s+|internal\s+)?(?:static\s+)?(?:virtual\s+|override\s+|abstract\s+|async\s+)?(?:[\w<>\[\],\s]+\s+)(\w+)\s*\(([^)]*)\)/);
    if (methodMatch && !line.startsWith('if') && !line.startsWith('while') && !line.startsWith('for') && !line.startsWith('//') && !line.startsWith('new ')) {
      const name = methodMatch[1];
      // Skip keywords that look like methods
      if (['if', 'while', 'for', 'foreach', 'switch', 'catch', 'using', 'return', 'throw', 'new'].includes(name)) continue;

      const params = methodMatch[2]
        ? methodMatch[2].split(',').map(p => p.trim().split(/\s+/).pop()).filter(Boolean)
        : [];
      const isPublic = line.includes('public');
      functions.push({
        name,
        startLine: i + 1,
        endLine: i + 1,
        params,
        isExported: isPublic,
        summary: '',
      });
      if (isPublic) {
        exports.push({ name, type: 'named', kind: 'function' });
      }
    }
  }

  return { imports, exports, functions, classes };
}

module.exports = { parseCSharpFile };
