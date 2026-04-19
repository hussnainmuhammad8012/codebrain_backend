const Parser = require('tree-sitter');
const { resolveImportPath } = require('./utils');

let pyParser = null;
function getPyParser() {
  if (!pyParser) {
    const Python = require('tree-sitter-python');
    pyParser = new Parser();
    pyParser.setLanguage(Python);
  }
  return pyParser;
}

function parsePythonFile(code, filePath, projectRoot) {
  const parser = getPyParser();
  const tree = parser.parse(code);
  const root = tree.rootNode;

  const imports = [];
  const exports = [];
  const functions = [];
  const classes = [];

  function walk(node) {
    switch (node.type) {
      case 'import_statement':
      case 'import_from_statement':
        handleImport(node);
        break;
      case 'function_definition':
        handleFunction(node);
        break;
      case 'class_definition':
        handleClass(node);
        break;
    }
    for (let i = 0; i < node.childCount; i++) {
      walk(node.children[i]);
    }
  }

  function handleImport(node) {
    if (node.type === 'import_from_statement') {
      const moduleNode = node.childForFieldName('module_name');
      if (!moduleNode) return;
      const source = moduleNode.text.replace(/\./g, '/');
      const isRelative = node.children.some(c => c.type === 'relative_import');
      const resolvedPath = isRelative
        ? resolveImportPath('./' + source + '.py', filePath, projectRoot)
        : null;
      imports.push({ source: moduleNode.text, resolvedPath, type: 'static', specifiers: [] });
    } else {
      const nameNode = node.childForFieldName('name');
      if (nameNode) {
        imports.push({ source: nameNode.text, resolvedPath: null, type: 'static', specifiers: [] });
      }
    }
  }

  function handleFunction(node) {
    const nameNode = node.childForFieldName('name');
    if (!nameNode) return;
    functions.push({
      name: nameNode.text,
      startLine: node.startPosition.row + 1,
      endLine: node.endPosition.row + 1,
      params: [],
      isExported: true,
    });
    exports.push({ name: nameNode.text, type: 'named', kind: 'function' });
  }

  function handleClass(node) {
    const nameNode = node.childForFieldName('name');
    if (!nameNode) return;
    classes.push({
      name: nameNode.text,
      startLine: node.startPosition.row + 1,
      endLine: node.endPosition.row + 1,
    });
    exports.push({ name: nameNode.text, type: 'named', kind: 'class' });
  }

  walk(root);
  return { imports, exports, functions, classes };
}

module.exports = { parsePythonFile };
