/**
 * C/C++ Parser — tree-sitter with regex fallback.
 * Handles #include directives, classes, structs, functions.
 */
const { resolveCppInclude } = require('./utils');

let cppParser = null;
let cParser = null;
let useTreeSitter = true;

function getCppParser() {
  if (cppParser) return cppParser;
  try {
    const Parser = require('tree-sitter');
    const Cpp = require('tree-sitter-cpp');
    cppParser = new Parser();
    cppParser.setLanguage(Cpp);
  } catch (e) {
    useTreeSitter = false;
  }
  return cppParser;
}

function parseCppFile(code, filePath, projectRoot, isC = false) {
  const parser = getCppParser();
  if (!useTreeSitter || !parser) {
    return parseCppRegex(code, filePath, projectRoot);
  }
  return parseCppTreeSitter(code, filePath, projectRoot, parser);
}

function parseCppTreeSitter(code, filePath, projectRoot, parser) {
  const tree = parser.parse(code);
  const root = tree.rootNode;

  const imports = [];
  const exports = [];
  const functions = [];
  const classes = [];

  function walk(node) {
    switch (node.type) {
      case 'preproc_include': {
        const pathNode = node.descendantsOfType('string_literal')[0] ||
                         node.descendantsOfType('system_lib_string')[0];
        if (pathNode) {
          const raw = pathNode.text.replace(/['"<>]/g, '');
          const isLocal = pathNode.type === 'string_literal';
          const resolvedPath = isLocal ? resolveCppInclude(raw, filePath, projectRoot) : null;
          imports.push({ source: raw, resolvedPath, type: isLocal ? 'local' : 'system', specifiers: [] });
        }
        break;
      }
      case 'class_specifier':
      case 'struct_specifier':
      case 'enum_specifier': {
        const nameNode = node.childForFieldName('name');
        if (nameNode) {
          classes.push({
            name: nameNode.text,
            startLine: node.startPosition.row + 1,
            endLine: node.endPosition.row + 1,
          });
        }
        break;
      }
      case 'namespace_definition': {
        const nameNode = node.childForFieldName('name');
        if (nameNode) {
          classes.push({
            name: nameNode.text,
            startLine: node.startPosition.row + 1,
            endLine: node.endPosition.row + 1,
          });
        }
        break;
      }
      case 'function_definition':
      case 'function_declarator': {
        const nameNode = node.childForFieldName('declarator') || node.childForFieldName('name');
        if (nameNode) {
          const name = nameNode.text.replace(/\([^)]*\)$/, '').split('::').pop();
          if (name && !name.includes('(')) {
            functions.push({
              name,
              startLine: node.startPosition.row + 1,
              endLine: node.endPosition.row + 1,
              params: [],
              isExported: true,
              summary: '',
            });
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

function parseCppRegex(code, filePath, projectRoot) {
  const imports = [];
  const exports = [];
  const functions = [];
  const classes = [];
  const lines = code.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    // #include "local.h" or #include <system.h>
    const includeMatch = line.match(/^#include\s+([<"])([^>"]+)[>"]/);
    if (includeMatch) {
      const isLocal = includeMatch[1] === '"';
      const source = includeMatch[2];
      const resolvedPath = isLocal ? resolveCppInclude(source, filePath, projectRoot) : null;
      imports.push({ source, resolvedPath, type: isLocal ? 'local' : 'system', specifiers: [] });
      continue;
    }

    // class/struct/enum/namespace
    const classMatch = line.match(/^(?:class|struct|enum(?:\s+class)?|namespace)\s+(\w+)/);
    if (classMatch) {
      classes.push({ name: classMatch[1], startLine: i + 1, endLine: i + 1 });
      continue;
    }

    // Function definitions (simplified)
    const fnMatch = line.match(/^(?:(?:static|inline|virtual|extern|const|unsigned|signed|void|int|float|double|char|bool|auto|std::\w+|string)\s+)+(\w+(?:::\w+)?)\s*\(/);
    if (fnMatch && !line.startsWith('#') && !line.startsWith('//')) {
      const name = fnMatch[1].split('::').pop();
      functions.push({
        name,
        startLine: i + 1,
        endLine: i + 1,
        params: [],
        isExported: true,
        summary: '',
      });
    }
  }

  return { imports, exports, functions, classes };
}

module.exports = { parseCppFile };
