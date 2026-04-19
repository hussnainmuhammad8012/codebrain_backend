/**
 * Kotlin Parser — regex-based (tree-sitter-kotlin npm package is less reliable).
 * Handles imports, classes (data/sealed/object), functions, and top-level declarations.
 */
const { resolveJavaImport } = require('./utils');

function parseKotlinFile(code, filePath, projectRoot) {
  const imports = [];
  const exports = [];
  const functions = [];
  const classes = [];
  const lines = code.split('\n');

  let inBlockComment = false;

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();

    // Handle block comments
    if (inBlockComment) {
      if (line.includes('*/')) inBlockComment = false;
      continue;
    }
    if (line.startsWith('/*')) {
      inBlockComment = true;
      if (line.includes('*/')) inBlockComment = false;
      continue;
    }
    if (line.startsWith('//')) continue;

    // Imports: import com.example.Thing
    const importMatch = line.match(/^import\s+([a-zA-Z0-9_.]+)/);
    if (importMatch) {
      const source = importMatch[1];
      const resolvedPath = resolveJavaImport(source, projectRoot);
      imports.push({ source, resolvedPath, type: 'static', specifiers: [] });
      continue;
    }

    // Classes: data class User(...), sealed class State, object Singleton, class Foo
    const classMatch = line.match(/^(?:public\s+|internal\s+|private\s+|protected\s+)?(?:abstract\s+|open\s+|final\s+)?(?:data\s+|sealed\s+|inner\s+|value\s+|inline\s+)?(?:class|interface|object|enum\s+class)\s+(\w+)/);
    if (classMatch) {
      classes.push({ name: classMatch[1], startLine: i + 1, endLine: i + 1 });
      // Kotlin has no explicit "public" keyword — everything is public by default
      if (!line.includes('private') && !line.includes('internal')) {
        exports.push({ name: classMatch[1], type: 'named', kind: 'class' });
      }
      continue;
    }

    // Functions: fun doThing(arg: String): Boolean
    const funMatch = line.match(/^(?:public\s+|internal\s+|private\s+|protected\s+)?(?:suspend\s+|inline\s+|override\s+|open\s+|abstract\s+)?fun\s+(?:<[^>]+>\s+)?(\w+)\s*\(([^)]*)\)/);
    if (funMatch) {
      const params = funMatch[2]
        ? funMatch[2].split(',').map(p => p.trim().split(/[:\s]/)[0]).filter(Boolean)
        : [];
      const isExported = !line.includes('private') && !line.includes('internal');
      functions.push({
        name: funMatch[1],
        startLine: i + 1,
        endLine: i + 1,
        params,
        isExported,
        summary: '',
      });
      if (isExported) {
        exports.push({ name: funMatch[1], type: 'named', kind: 'function' });
      }
    }
  }

  return { imports, exports, functions, classes };
}

module.exports = { parseKotlinFile };
