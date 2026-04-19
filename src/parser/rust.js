/**
 * Rust Parser — tree-sitter with regex fallback.
 * Handles use/mod declarations, fn, struct/enum/trait/impl.
 * pub keyword = exported.
 */
const { resolveRustImport } = require('./utils');

let rustParser = null;
let useTreeSitter = true;

function getParser() {
  if (rustParser) return rustParser;
  try {
    const Parser = require('tree-sitter');
    const Rust = require('tree-sitter-rust');
    rustParser = new Parser();
    rustParser.setLanguage(Rust);
  } catch (e) {
    useTreeSitter = false;
  }
  return rustParser;
}

function parseRustFile(code, filePath, projectRoot) {
  const parser = getParser();
  if (!useTreeSitter || !parser) {
    return parseRustRegex(code, filePath, projectRoot);
  }
  return parseRustTreeSitter(code, filePath, projectRoot, parser);
}

function parseRustTreeSitter(code, filePath, projectRoot, parser) {
  const tree = parser.parse(code);
  const root = tree.rootNode;

  const imports = [];
  const exports = [];
  const functions = [];
  const classes = [];

  function walk(node) {
    switch (node.type) {
      case 'use_declaration': {
        const pathText = node.text.replace(/^(pub\s+)?use\s+/, '').replace(/;$/, '');
        const source = pathText.split('::')[0];
        const resolvedPath = resolveRustImport(source, filePath, projectRoot);
        imports.push({ source: pathText, resolvedPath, type: 'static', specifiers: [] });
        break;
      }
      case 'mod_item': {
        const nameNode = node.childForFieldName('name');
        if (nameNode && !node.childForFieldName('body')) {
          // mod foo; (external module declaration)
          const resolvedPath = resolveRustImport(nameNode.text, filePath, projectRoot);
          imports.push({ source: nameNode.text, resolvedPath, type: 'mod', specifiers: [] });
        }
        break;
      }
      case 'function_item': {
        const nameNode = node.childForFieldName('name');
        if (nameNode) {
          const isPub = node.text.startsWith('pub');
          const paramsNode = node.childForFieldName('parameters');
          const params = [];
          if (paramsNode) {
            const paramNodes = paramsNode.descendantsOfType('parameter');
            paramNodes.forEach(p => {
              const pattern = p.childForFieldName('pattern');
              if (pattern) params.push(pattern.text);
            });
          }
          functions.push({
            name: nameNode.text,
            startLine: node.startPosition.row + 1,
            endLine: node.endPosition.row + 1,
            params,
            isExported: isPub,
            summary: '',
          });
          if (isPub) exports.push({ name: nameNode.text, type: 'named', kind: 'function' });
        }
        break;
      }
      case 'struct_item':
      case 'enum_item':
      case 'trait_item':
      case 'impl_item': {
        const nameNode = node.childForFieldName('name') || node.childForFieldName('type');
        if (nameNode) {
          const name = nameNode.text.split('<')[0]; // Strip generics
          const isPub = node.text.startsWith('pub');
          classes.push({
            name,
            startLine: node.startPosition.row + 1,
            endLine: node.endPosition.row + 1,
          });
          if (isPub) exports.push({ name, type: 'named', kind: 'class' });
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

function parseRustRegex(code, filePath, projectRoot) {
  const imports = [];
  const exports = [];
  const functions = [];
  const classes = [];
  const lines = code.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    // use statements
    const useMatch = line.match(/^(?:pub\s+)?use\s+([^;]+);/);
    if (useMatch) {
      const source = useMatch[1].split('::')[0];
      const resolvedPath = resolveRustImport(source, filePath, projectRoot);
      imports.push({ source: useMatch[1], resolvedPath, type: 'static', specifiers: [] });
      continue;
    }

    // mod declarations
    const modMatch = line.match(/^(?:pub\s+)?mod\s+(\w+)\s*;/);
    if (modMatch) {
      const resolvedPath = resolveRustImport(modMatch[1], filePath, projectRoot);
      imports.push({ source: modMatch[1], resolvedPath, type: 'mod', specifiers: [] });
      continue;
    }

    // Functions
    const fnMatch = line.match(/^(pub(?:\(crate\))?\s+)?(?:async\s+)?fn\s+(\w+)\s*[<(]/);
    if (fnMatch) {
      const isPub = !!fnMatch[1];
      functions.push({
        name: fnMatch[2],
        startLine: i + 1,
        endLine: i + 1,
        params: [],
        isExported: isPub,
        summary: '',
      });
      if (isPub) exports.push({ name: fnMatch[2], type: 'named', kind: 'function' });
      continue;
    }

    // Structs, enums, traits
    const structMatch = line.match(/^(pub\s+)?(?:struct|enum|trait)\s+(\w+)/);
    if (structMatch) {
      const isPub = !!structMatch[1];
      classes.push({ name: structMatch[2], startLine: i + 1, endLine: i + 1 });
      if (isPub) exports.push({ name: structMatch[2], type: 'named', kind: 'class' });
      continue;
    }

    // Impl blocks
    const implMatch = line.match(/^impl(?:<[^>]+>)?\s+(\w+)/);
    if (implMatch) {
      classes.push({ name: implMatch[1], startLine: i + 1, endLine: i + 1 });
    }
  }

  return { imports, exports, functions, classes };
}

module.exports = { parseRustFile };
