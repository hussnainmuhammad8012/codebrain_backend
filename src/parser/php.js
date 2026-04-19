/**
 * PHP Parser — tree-sitter with regex fallback.
 * Handles use/require/include, classes, functions, namespaces.
 */
const { resolvePhpImport, resolveImportPath } = require('./utils');

let phpParser = null;
let useTreeSitter = true;

function getParser() {
  if (phpParser) return phpParser;
  try {
    const Parser = require('tree-sitter');
    const PHP = require('tree-sitter-php').php;
    phpParser = new Parser();
    phpParser.setLanguage(PHP);
  } catch (e) {
    useTreeSitter = false;
  }
  return phpParser;
}

function parsePhpFile(code, filePath, projectRoot) {
  // Always use regex for PHP — tree-sitter-php API varies between versions
  return parsePhpRegex(code, filePath, projectRoot);
}

function parsePhpRegex(code, filePath, projectRoot) {
  const imports = [];
  const exports = [];
  const functions = [];
  const classes = [];
  const lines = code.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    // use App\Models\User;
    const useMatch = line.match(/^use\s+([A-Za-z0-9_\\]+)\s*(?:as\s+\w+)?;/);
    if (useMatch) {
      const source = useMatch[1];
      const resolvedPath = resolvePhpImport(source, projectRoot);
      imports.push({ source, resolvedPath, type: 'static', specifiers: [] });
      continue;
    }

    // require, require_once, include, include_once
    const requireMatch = line.match(/(?:require|require_once|include|include_once)\s*\(?['"]([^'"]+)['"]\)?/);
    if (requireMatch) {
      const source = requireMatch[1];
      const resolvedPath = resolveImportPath(source, filePath, projectRoot);
      imports.push({ source, resolvedPath, type: 'require', specifiers: [] });
      continue;
    }

    // namespace App\Models;
    const nsMatch = line.match(/^namespace\s+([A-Za-z0-9_\\]+)\s*;/);
    if (nsMatch) {
      // Namespace is informational — used for context
      continue;
    }

    // class, interface, trait, enum
    const classMatch = line.match(/^(?:abstract\s+|final\s+)?(?:class|interface|trait|enum)\s+(\w+)/);
    if (classMatch) {
      classes.push({ name: classMatch[1], startLine: i + 1, endLine: i + 1 });
      exports.push({ name: classMatch[1], type: 'named', kind: 'class' });
      continue;
    }

    // function declarations
    const fnMatch = line.match(/^(?:public\s+|protected\s+|private\s+)?(?:static\s+)?function\s+(\w+)\s*\(([^)]*)\)/);
    if (fnMatch) {
      const params = fnMatch[2]
        ? fnMatch[2].split(',').map(p => p.trim().replace(/^[?&]/, '').split(/[\s=]/)[0]).filter(Boolean)
        : [];
      const isPublic = line.includes('public') || (!line.includes('private') && !line.includes('protected'));
      functions.push({
        name: fnMatch[1],
        startLine: i + 1,
        endLine: i + 1,
        params,
        isExported: isPublic,
        summary: '',
      });
      if (isPublic) {
        exports.push({ name: fnMatch[1], type: 'named', kind: 'function' });
      }
    }
  }

  return { imports, exports, functions, classes };
}

module.exports = { parsePhpFile };
