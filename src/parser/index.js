const fs = require('fs');
const path = require('path');
const { getLanguageFromExtension } = require('./utils');
const { SUPPORTED_EXTENSIONS, MAX_FILE_SIZE_BYTES } = require('../config');

// Import all language parsers
const { parseJavaScriptFile } = require('./javascript');
const { parsePythonFile } = require('./python');
const { parseJavaFile } = require('./java');
const { parseKotlinFile } = require('./kotlin');
const { parseDartFile } = require('./dart');
const { parseCppFile } = require('./cpp');
const { parseGoFile } = require('./go');
const { parseRustFile } = require('./rust');
const { parsePhpFile } = require('./php');
const { parseRubyFile } = require('./ruby');
const { parseCSharpFile } = require('./csharp');
const { parseUniversalFile } = require('./universal');

function parseFile(absolutePath, projectRoot) {
  const ext = path.extname(absolutePath).toLowerCase();
  const language = getLanguageFromExtension(ext);
  if (!language) return null;

  // Ensure canonical paths for reliable relative path calculation on Windows
  const canonicalRoot = path.resolve(projectRoot);
  const canonicalPath = path.resolve(absolutePath);

  let code;
  try {
    const stat = fs.statSync(canonicalPath);
    if (stat.size > MAX_FILE_SIZE_BYTES) return null;
    code = fs.readFileSync(canonicalPath, 'utf8');
  } catch (e) {
    return null;
  }

  // Force forward slashes so Windows paths match standard URL-like import strings throughout the app
  const relativePath = path.relative(canonicalRoot, canonicalPath).replace(/\\/g, '/');
  const linesOfCode = code.split('\n').length;

  // Extract a file-level summary (first few lines of comments)
  const fileSummary = code.split('\n')
    .slice(0, 10)
    .filter(l => l.trim().startsWith('//') || l.trim().startsWith('/*') || l.trim().startsWith('*') ||
                  l.trim().startsWith('#') || l.trim().startsWith('--') || l.trim().startsWith('"""'))
    .join(' ')
    .replace(/[\/\*#\-"]/g, '')
    .trim()
    .substring(0, 300);

  let parsed;

  try {
    switch (language) {
      case 'javascript':
      case 'typescript': {
        const isTypeScript = ext === '.ts' || ext === '.tsx';
        parsed = parseJavaScriptFile(code, absolutePath, projectRoot, isTypeScript);
        break;
      }
      case 'python':
        parsed = parsePythonFile(code, absolutePath, projectRoot);
        break;
      case 'java':
        parsed = parseJavaFile(code, absolutePath, projectRoot);
        break;
      case 'kotlin':
        parsed = parseKotlinFile(code, absolutePath, projectRoot);
        break;
      case 'dart':
        parsed = parseDartFile(code, absolutePath, projectRoot);
        break;
      case 'c':
      case 'cpp':
        parsed = parseCppFile(code, absolutePath, projectRoot, language === 'c');
        break;
      case 'go':
        parsed = parseGoFile(code, absolutePath, projectRoot);
        break;
      case 'rust':
        parsed = parseRustFile(code, absolutePath, projectRoot);
        break;
      case 'php':
        parsed = parsePhpFile(code, absolutePath, projectRoot);
        break;
      case 'ruby':
        parsed = parseRubyFile(code, absolutePath, projectRoot);
        break;
      case 'csharp':
        parsed = parseCSharpFile(code, absolutePath, projectRoot);
        break;
      default:
        // Universal fallback for any other language
        parsed = parseUniversalFile(code, absolutePath, projectRoot, language);
        break;
    }
  } catch (e) {
    // If any parser crashes, fall back to universal
    try {
      parsed = parseUniversalFile(code, absolutePath, projectRoot, language);
    } catch (e2) {
      parsed = { imports: [], exports: [], functions: [], classes: [] };
    }
  }

  return {
    id: relativePath,
    absolutePath: canonicalPath,
    relativePath,
    language,
    exists: true,
    imports: parsed.imports,
    exports: parsed.exports,
    functions: parsed.functions,
    classes: parsed.classes,
    linesOfCode,
    fileSummary,
    codeContent: code, // Required for AST analysis and reporting
    lastModified: fs.statSync(canonicalPath).mtimeMs,
  };
}

module.exports = { parseFile };
