/**
 * Java Parser — uses tree-sitter-java for AST-based parsing.
 * Falls back to regex if tree-sitter-java is not installed.
 */
const { resolveJavaImport } = require('./utils');

let javaParser = null;
let useTreeSitter = true;

function getParser() {
  if (javaParser) return javaParser;
  try {
    const Parser = require('tree-sitter');
    const Java = require('tree-sitter-java');
    javaParser = new Parser();
    javaParser.setLanguage(Java);
  } catch (e) {
    useTreeSitter = false;
  }
  return javaParser;
}

function parseJavaFile(code, filePath, projectRoot) {
  const parser = getParser();
  if (!useTreeSitter || !parser) {
    return parseJavaRegex(code, filePath, projectRoot);
  }
  return parseJavaTreeSitter(code, filePath, projectRoot, parser);
}

function parseJavaTreeSitter(code, filePath, projectRoot, parser) {
  const tree = parser.parse(code);
  const root = tree.rootNode;

  const imports = [];
  const exports = [];
  const functions = [];
  const classes = [];

  function walk(node) {
    switch (node.type) {
      case 'import_declaration': {
        const pathNode = node.descendantsOfType('scoped_identifier')[0] ||
                         node.descendantsOfType('identifier')[0];
        if (pathNode) {
          const source = pathNode.text;
          const resolvedPath = resolveJavaImport(source, projectRoot);
          imports.push({ source, resolvedPath, type: 'static', specifiers: [] });
        }
        break;
      }
      case 'class_declaration':
      case 'interface_declaration':
      case 'enum_declaration':
      case 'record_declaration': {
        const nameNode = node.childForFieldName('name');
        if (nameNode) {
          classes.push({
            name: nameNode.text,
            startLine: node.startPosition.row + 1,
            endLine: node.endPosition.row + 1,
          });
          // Public classes are exports
          const modifiers = node.descendantsOfType('modifiers')[0];
          if (modifiers && modifiers.text.includes('public')) {
            exports.push({ name: nameNode.text, type: 'named', kind: 'class' });
          }
        }
        break;
      }
      case 'method_declaration':
      case 'constructor_declaration': {
        const nameNode = node.childForFieldName('name');
        if (nameNode) {
          const paramsNode = node.childForFieldName('parameters');
          const params = [];
          if (paramsNode) {
            const formalParams = paramsNode.descendantsOfType('formal_parameter');
            formalParams.forEach(p => {
              const pName = p.childForFieldName('name');
              if (pName) params.push(pName.text);
            });
          }

          const isPublic = node.parent &&
            node.parent.descendantsOfType('modifiers').some(m => m.text.includes('public'));

          functions.push({
            name: nameNode.text,
            startLine: node.startPosition.row + 1,
            endLine: node.endPosition.row + 1,
            params,
            isExported: isPublic || false,
            summary: '',
          });

          if (isPublic) {
            exports.push({ name: nameNode.text, type: 'named', kind: 'function' });
          }
        }
        break;
      }
    }
    for (let i = 0; i < node.childCount; i++) {
      walk(node.children[i]);
    }
  }

  walk(root);
  return { imports, exports, functions, classes };
}

function parseJavaRegex(code, filePath, projectRoot) {
  const imports = [];
  const exports = [];
  const functions = [];
  const classes = [];
  const lines = code.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    // Imports: import com.example.Thing;
    const importMatch = line.match(/^import\s+(?:static\s+)?([a-zA-Z0-9_.]+)\s*;/);
    if (importMatch) {
      const source = importMatch[1];
      const resolvedPath = resolveJavaImport(source, projectRoot);
      imports.push({ source, resolvedPath, type: 'static', specifiers: [] });
      continue;
    }

    // Classes: public class Foo extends Bar implements Baz
    const classMatch = line.match(/^(?:public\s+|private\s+|protected\s+)?(?:abstract\s+|final\s+)?(?:class|interface|enum|record)\s+(\w+)/);
    if (classMatch) {
      classes.push({ name: classMatch[1], startLine: i + 1, endLine: i + 1 });
      if (line.includes('public')) {
        exports.push({ name: classMatch[1], type: 'named', kind: 'class' });
      }
      continue;
    }

    // Methods: public void doThing(String arg)
    const methodMatch = line.match(/^(?:public\s+|private\s+|protected\s+)?(?:static\s+)?(?:final\s+)?(?:abstract\s+)?(?:synchronized\s+)?(?:\w+(?:<[^>]+>)?)\s+(\w+)\s*\(([^)]*)\)/);
    if (methodMatch && !line.includes('new ') && !line.startsWith('//') && !line.startsWith('*')) {
      const params = methodMatch[2] ? methodMatch[2].split(',').map(p => p.trim().split(/\s+/).pop()) : [];
      const isPublic = line.includes('public');
      functions.push({
        name: methodMatch[1],
        startLine: i + 1,
        endLine: i + 1,
        params: params.filter(Boolean),
        isExported: isPublic,
        summary: '',
      });
      if (isPublic) {
        exports.push({ name: methodMatch[1], type: 'named', kind: 'function' });
      }
    }
  }

  return { imports, exports, functions, classes };
}

module.exports = { parseJavaFile };
