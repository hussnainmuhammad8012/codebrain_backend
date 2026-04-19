const Parser = require('tree-sitter');
const JavaScript = require('tree-sitter-javascript');
const { resolveImportPath } = require('./utils');

const jsParser = new Parser();
jsParser.setLanguage(JavaScript);

let tsParser = null;
function getTsParser() {
  if (!tsParser) {
    const TypeScript = require('tree-sitter-typescript').typescript;
    tsParser = new Parser();
    tsParser.setLanguage(TypeScript);
  }
  return tsParser;
}

function parseJavaScriptFile(code, filePath, projectRoot, isTypeScript = false) {
  const parser = isTypeScript ? getTsParser() : jsParser;
  const tree = parser.parse(code);
  const root = tree.rootNode;

  const imports = [];
  const exports = [];
  const functions = [];
  const classes = [];

  function walk(node) {
    switch (node.type) {
      case 'import_statement':
      case 'import_declaration':
        handleImport(node);
        break;
      case 'export_statement':
      case 'export_declaration':
        handleExport(node);
        break;
      case 'call_expression':
        handleCallExpression(node);
        break;
      case 'function_declaration':
      case 'function':
        handleFunction(node, false);
        break;
      case 'variable_declaration':
        handleVariableDeclaration(node);
        break;
      case 'class_declaration':
        handleClass(node);
        break;
      case 'lexical_declaration':
        handleLexicalDeclaration(node);
        break;
      case 'expression_statement':
        handleExpressionStatement(node);
        break;
    }
    for (let i = 0; i < node.childCount; i++) {
      walk(node.children[i]);
    }
  }

  function handleExpressionStatement(node) {
    const expression = node.firstChild;
    if (expression && expression.type === 'assignment_expression') {
      const left = expression.childForFieldName('left');
      const right = expression.childForFieldName('right');
      
      if (left && left.text === 'module.exports') {
        exports.push({ name: 'default', type: 'default', kind: 'cjs' });
      } else if (left && left.text.startsWith('exports.')) {
        const name = left.text.split('.')[1];
        exports.push({ name, type: 'named', kind: 'cjs' });
      }
    }
  }

  function handleCallExpression(node) {
    const functionNode = node.childForFieldName('function');
    if (functionNode && functionNode.type === 'import') {
      const argumentsNode = node.childForFieldName('arguments');
      if (argumentsNode && argumentsNode.firstChild && argumentsNode.firstChild.nextSibling) {
        const sourceNode = argumentsNode.firstChild.nextSibling;
        if (sourceNode.type === 'string') {
          const source = sourceNode.text.replace(/['"]/g, '');
          const resolvedPath = resolveImportPath(source, filePath, projectRoot);
          imports.push({
            source,
            resolvedPath,
            type: 'dynamic',
            specifiers: [],
          });
        }
      }
    } else if (functionNode && functionNode.text === 'require') {
      const argumentsNode = node.childForFieldName('arguments');
      if (argumentsNode && argumentsNode.firstChild && argumentsNode.firstChild.nextSibling) {
        const sourceNode = argumentsNode.firstChild.nextSibling;
        if (sourceNode.type === 'string') {
          const source = sourceNode.text.replace(/['"]/g, '');
          const resolvedPath = resolveImportPath(source, filePath, projectRoot);
          imports.push({
            source,
            resolvedPath,
            type: 'require',
            specifiers: [],
          });
        }
      }
    }
  }

  function handleImport(node) {
    const sourceNode = node.childForFieldName('source') || node.descendantsOfType('string')[0];
    if (!sourceNode) return;
    const source = sourceNode.text.replace(/['"]/g, '');
    const resolvedPath = resolveImportPath(source, filePath, projectRoot);

    const specifiers = [];
    const importClause = node.childForFieldName('import_clause') || node.children.find(c => c.type === 'import_clause');
    if (importClause) {
      const namedImports = importClause.descendantsOfType('import_specifier');
      namedImports.forEach(s => {
        const name = s.childForFieldName('name') || s.firstChild;
        if (name) specifiers.push(name.text);
      });
      const defaultId = importClause.descendantsOfType('identifier');
      if (defaultId.length > 0 && namedImports.length === 0) {
        specifiers.push(defaultId[0].text);
      }
    }

    imports.push({
      source,
      resolvedPath,
      type: 'static',
      specifiers,
    });
  }

  function handleExport(node) {
    const declaration = node.childForFieldName('declaration');
    if (!declaration) {
      const value = node.childForFieldName('value');
      if (value) {
        exports.push({ name: 'default', type: 'default', kind: value.type });
      }
      return;
    }

    if (declaration.type === 'function_declaration' || declaration.type === 'class_declaration') {
      const nameNode = declaration.childForFieldName('name');
      if (nameNode) {
        exports.push({
          name: nameNode.text,
          type: node.children.some(c => c.text === 'default') ? 'default' : 'named',
          kind: declaration.type === 'function_declaration' ? 'function' : 'class',
        });
      }
    } else if (declaration.type === 'lexical_declaration' || declaration.type === 'variable_declaration') {
      const declarators = declaration.descendantsOfType('variable_declarator');
      declarators.forEach(d => {
        const nameNode = d.childForFieldName('name');
        if (nameNode) {
          exports.push({ name: nameNode.text, type: 'named', kind: 'variable' });
        }
      });
    }
  }

  function handleFunction(node, isExported) {
    const nameNode = node.childForFieldName('name');
    if (!nameNode) return;
    
    const paramsNode = node.childForFieldName('parameters');
    const params = [];
    if (paramsNode) {
      for (let i = 0; i < paramsNode.childCount; i++) {
        const child = paramsNode.children[i];
        if (child.type === 'identifier' || child.type === 'formal_parameter') {
          params.push(child.text);
        } else if (child.type === 'assignment_pattern') {
          const left = child.childForFieldName('left');
          if (left) params.push(left.text);
        }
      }
    }

    // Try to get JSDoc/Comments above the function
    let summary = '';
    let prev = node.previousSibling;
    while (prev && (prev.type === 'comment')) {
      summary = prev.text.replace(/[\/\*]/g, '').trim() + ' ' + summary;
      prev = prev.previousSibling;
    }

    functions.push({
      name: nameNode.text,
      startLine: node.startPosition.row + 1,
      endLine: node.endPosition.row + 1,
      params,
      isExported,
      summary: summary.trim().substring(0, 200),
    });
  }

  function handleVariableDeclaration(node) {
    const declarators = node.descendantsOfType('variable_declarator');
    declarators.forEach(d => {
      const value = d.childForFieldName('value');
      const nameNode = d.childForFieldName('name');
      if (nameNode && value && (value.type === 'arrow_function' || value.type === 'function')) {
        const paramsNode = value.childForFieldName('parameters');
        const params = paramsNode 
          ? paramsNode.descendantsOfType('identifier').map(n => n.text)
          : [];

        functions.push({
          name: nameNode.text,
          startLine: d.startPosition.row + 1,
          endLine: d.endPosition.row + 1,
          params,
          isExported: false,
          summary: '',
        });
      }
    });
  }

  function handleLexicalDeclaration(node) {
    handleVariableDeclaration(node);
  }

  function handleClass(node) {
    const nameNode = node.childForFieldName('name');
    if (!nameNode) return;
    classes.push({
      name: nameNode.text,
      startLine: node.startPosition.row + 1,
      endLine: node.endPosition.row + 1,
    });
  }

  walk(root);

  return { imports, exports, functions, classes };
}

module.exports = { parseJavaScriptFile };
