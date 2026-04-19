/**
 * Universal Fallback Parser — regex-based.
 * Works for ANY programming language by detecting common code patterns.
 * Best-effort: ensures every file at least appears as a node with basic metadata.
 *
 * Supports: Swift, Scala, Lua, R, Shell, YAML, JSON, XML, Gradle, CMake,
 *           and any other text-based source file.
 */

function parseUniversalFile(code, filePath, projectRoot, language = 'unknown') {
  const imports = [];
  const exports = [];
  const functions = [];
  const classes = [];
  const lines = code.split('\n');

  // Language-specific import patterns
  const importPatterns = [
    // Python-like
    /^(?:from\s+\S+\s+)?import\s+(.+)/,
    // JS/TS
    /^(?:import|require)\s*\(?['"]([^'"]+)['"]\)?/,
    // C/C++
    /^#include\s+[<"]([^>"]+)[>"]/,
    // Java/Kotlin
    /^import\s+([a-zA-Z0-9._*]+)\s*;?/,
    // Rust
    /^(?:use|mod)\s+([^;]+);/,
    // Go
    /^\s*"([^"]+)"/,
    // PHP
    /^(?:use|require|require_once|include|include_once)\s+(.+)/,
    // Ruby
    /^require(?:_relative)?\s+['"]([^'"]+)['"]/,
    // Swift
    /^import\s+(\w+)/,
    // Scala
    /^import\s+(.+)/,
    // Dart
    /^import\s+['"]([^'"]+)['"]/,
    // Lua
    /^(?:require|dofile|loadfile)\s*\(?['"]([^'"]+)['"]\)?/,
    // CMake
    /^(?:find_package|include|add_subdirectory)\s*\(([^\s)]+)/,
    // Gradle
    /implementation\s+['"]([^'"]+)['"]/,
  ];

  // Common class/type patterns across languages
  const classPatterns = [
    /^(?:export\s+)?(?:public\s+|private\s+|protected\s+|internal\s+)?(?:abstract\s+|sealed\s+|final\s+|open\s+|data\s+)?(?:class|struct|interface|enum|trait|protocol|object|module|type|record)\s+(\w+)/,
    /^(?:case\s+class|sealed\s+trait)\s+(\w+)/,
  ];

  // Common function patterns across languages
  const functionPatterns = [
    // def, fn, func, fun, function, sub
    /^(?:export\s+)?(?:public\s+|private\s+|protected\s+)?(?:static\s+)?(?:async\s+)?(?:def|fn|func|fun|function|sub|proc|method|subroutine)\s+(\w+)\s*\(([^)]*)\)/,
    // C-style: type name(args)
    /^(?:public\s+|private\s+)?(?:static\s+)?(?:void|int|float|double|char|bool|string|auto|var|let|const)\s+(\w+)\s*\(([^)]*)\)/,
    // Lambda/arrow: const name = (...) =>
    /^(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s+)?\([^)]*\)\s*=>/,
  ];

  let inBlockComment = false;

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();

    // Skip block comments
    if (inBlockComment) {
      if (line.includes('*/') || line.includes('=end') || line.includes('--]]')) {
        inBlockComment = false;
      }
      continue;
    }
    if (line.startsWith('/*') || line.startsWith('=begin') || line.startsWith('--[[')) {
      inBlockComment = true;
      if (line.includes('*/')) inBlockComment = false;
      continue;
    }

    // Skip single-line comments
    if (line.startsWith('//') || line.startsWith('#') || line.startsWith('--') ||
        line.startsWith(';;') || line.startsWith('!') || line.startsWith('REM ')) {
      continue;
    }

    // Try import patterns
    for (const pattern of importPatterns) {
      const match = line.match(pattern);
      if (match) {
        const source = match[1].replace(/[;,'"]/g, '').trim();
        if (source && source.length > 1 && source.length < 200) {
          imports.push({ source, resolvedPath: null, type: 'static', specifiers: [] });
        }
        break;
      }
    }

    // Try class patterns
    for (const pattern of classPatterns) {
      const match = line.match(pattern);
      if (match) {
        classes.push({ name: match[1], startLine: i + 1, endLine: i + 1 });
        exports.push({ name: match[1], type: 'named', kind: 'class' });
        break;
      }
    }

    // Try function patterns
    for (const pattern of functionPatterns) {
      const match = line.match(pattern);
      if (match) {
        const name = match[1];
        if (name && !['if', 'while', 'for', 'switch', 'catch', 'return', 'throw', 'else'].includes(name)) {
          const params = match[2] ? match[2].split(',').map(p => p.trim().split(/[\s:=]/)[0]).filter(Boolean) : [];
          functions.push({
            name,
            startLine: i + 1,
            endLine: i + 1,
            params: params.slice(0, 10),
            isExported: true,
            summary: '',
          });
        }
        break;
      }
    }
  }

  return { imports, exports, functions, classes };
}

module.exports = { parseUniversalFile };
