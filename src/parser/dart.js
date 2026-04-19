/**
 * Dart/Flutter Parser — regex-based.
 * Handles Flutter project structure with package: imports resolution.
 */
const { resolveDartImport } = require('./utils');

function parseDartFile(code, filePath, projectRoot) {
  const imports = [];
  const exports = [];
  const functions = [];
  const classes = [];
  const lines = code.split('\n');

  let inBlockComment = false;

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();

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

    // Imports: import 'package:app/feature.dart'; import '../widget.dart';
    const importMatch = line.match(/^import\s+['"]([^'"]+)['"]/);
    if (importMatch) {
      const source = importMatch[1];
      // Skip dart: SDK imports
      if (source.startsWith('dart:')) {
        imports.push({ source, resolvedPath: null, type: 'static', specifiers: [] });
      } else {
        const resolvedPath = resolveDartImport(source, filePath, projectRoot);
        imports.push({ source, resolvedPath, type: 'static', specifiers: [] });
      }
      continue;
    }

    // Exports: export 'src/widget.dart';
    const exportMatch = line.match(/^export\s+['"]([^'"]+)['"]/);
    if (exportMatch) {
      const source = exportMatch[1];
      const resolvedPath = resolveDartImport(source, filePath, projectRoot);
      exports.push({ name: source, type: 'named', kind: 'export' });
      // Also add as import edge
      imports.push({ source, resolvedPath, type: 'export', specifiers: [] });
      continue;
    }

    // Part directive: part 'file.dart'; / part of 'file.dart';
    const partMatch = line.match(/^part\s+(?:of\s+)?['"]([^'"]+)['"]/);
    if (partMatch) {
      const source = partMatch[1];
      const resolvedPath = resolveDartImport(source, filePath, projectRoot);
      imports.push({ source, resolvedPath, type: 'part', specifiers: [] });
      continue;
    }

    // Classes: class MyWidget extends StatefulWidget, mixin Foo, extension Bar on Baz
    const classMatch = line.match(/^(?:abstract\s+)?(?:class|mixin|extension)\s+(\w+)/);
    if (classMatch) {
      classes.push({ name: classMatch[1], startLine: i + 1, endLine: i + 1 });
      // In Dart, everything without _ prefix is public
      if (!classMatch[1].startsWith('_')) {
        exports.push({ name: classMatch[1], type: 'named', kind: 'class' });
      }
      continue;
    }

    // Enum: enum MyEnum { ... }
    const enumMatch = line.match(/^enum\s+(\w+)/);
    if (enumMatch) {
      classes.push({ name: enumMatch[1], startLine: i + 1, endLine: i + 1 });
      if (!enumMatch[1].startsWith('_')) {
        exports.push({ name: enumMatch[1], type: 'named', kind: 'class' });
      }
      continue;
    }

    // Functions: void doThing(String arg) { / Future<void> doThing() async {
    // Also catches top-level functions
    const fnMatch = line.match(/^(?:static\s+)?(?:Future<[^>]+>\s+|void\s+|int\s+|double\s+|String\s+|bool\s+|List<[^>]+>\s+|Map<[^>]+>\s+|Set<[^>]+>\s+|dynamic\s+|\w+\s+)(\w+)\s*\(([^)]*)\)/);
    if (fnMatch && !line.startsWith('if') && !line.startsWith('while') && !line.startsWith('for') && !line.startsWith('switch') && !line.startsWith('return')) {
      const params = fnMatch[2]
        ? fnMatch[2].split(',').map(p => p.trim().split(/\s+/).pop()).filter(Boolean)
        : [];
      const isExported = !fnMatch[1].startsWith('_');
      functions.push({
        name: fnMatch[1],
        startLine: i + 1,
        endLine: i + 1,
        params,
        isExported,
        summary: '',
      });
    }
  }

  return { imports, exports, functions, classes };
}

module.exports = { parseDartFile };
