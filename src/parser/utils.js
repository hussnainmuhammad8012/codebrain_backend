const path = require('path');
const fs = require('fs');
const { SUPPORTED_EXTENSIONS, LANGUAGE_MAP } = require('../config');

/**
 * Get the language identifier from a file extension.
 */
function getLanguageFromExtension(ext) {
  return LANGUAGE_MAP[ext] || null;
}

/**
 * Resolve a relative/alias import path to a project-relative file path.
 * Works for JS/TS/Python and generic relative imports.
 */
function resolveImportPath(importSource, importingFilePath, projectRoot) {
  if (!importSource.startsWith('.') && !importSource.startsWith('/') && !importSource.startsWith('@/')) {
    return null;
  }

  const absoluteProjectRoot = path.resolve(projectRoot);
  const importingDir = path.dirname(importingFilePath);
  let resolved;

  if (importSource.startsWith('@/')) {
    // Common alias: @/ → src/
    resolved = path.resolve(absoluteProjectRoot, 'src', importSource.substring(2));
  } else {
    resolved = path.resolve(importingDir, importSource);
  }

  const absoluteResolved = path.resolve(resolved);

  if (!path.extname(absoluteResolved)) {
    for (const ext of SUPPORTED_EXTENSIONS) {
      const candidate = absoluteResolved + ext;
      if (fs.existsSync(candidate)) {
        const rel = path.relative(absoluteProjectRoot, candidate).replace(/\\/g, '/');
        if (!rel.startsWith('..')) return rel;
      }
    }
    for (const ext of SUPPORTED_EXTENSIONS) {
      const candidate = path.join(absoluteResolved, 'index' + ext);
      if (fs.existsSync(candidate)) {
        const rel = path.relative(absoluteProjectRoot, candidate).replace(/\\/g, '/');
        if (!rel.startsWith('..')) return rel;
      }
    }
  }

  const rel = path.relative(absoluteProjectRoot, absoluteResolved).replace(/\\/g, '/');
  return rel.startsWith('..') ? null : rel;
}

/**
 * Resolve Java-style package imports: com.example.MyClass → com/example/MyClass.java
 * Searches the project for a matching file.
 */
function resolveJavaImport(importSource, projectRoot) {
  // Convert package notation to path: com.example.Thing → com/example/Thing
  const pathParts = importSource.split('.');
  const possibleRel = pathParts.join('/');

  const absoluteProjectRoot = path.resolve(projectRoot);

  // Search for matching .java or .kt file
  for (const ext of ['.java', '.kt']) {
    // Direct match
    const directCandidate = path.join(absoluteProjectRoot, possibleRel + ext);
    if (fs.existsSync(directCandidate)) {
      return path.relative(absoluteProjectRoot, directCandidate).replace(/\\/g, '/');
    }
    // Search inside src/main/java (Maven/Gradle convention)
    const mavenCandidate = path.join(absoluteProjectRoot, 'src', 'main', 'java', possibleRel + ext);
    if (fs.existsSync(mavenCandidate)) {
      return path.relative(absoluteProjectRoot, mavenCandidate).replace(/\\/g, '/');
    }
    const kotlinCandidate = path.join(absoluteProjectRoot, 'src', 'main', 'kotlin', possibleRel + ext);
    if (fs.existsSync(kotlinCandidate)) {
      return path.relative(absoluteProjectRoot, kotlinCandidate).replace(/\\/g, '/');
    }
  }
  return null;
}

/**
 * Resolve Dart/Flutter imports: package:app/feature/widget.dart → lib/feature/widget.dart
 */
function resolveDartImport(importSource, importingFilePath, projectRoot) {
  const absoluteProjectRoot = path.resolve(projectRoot);

  if (importSource.startsWith('package:')) {
    // package:app_name/path.dart → lib/path.dart
    const afterPackage = importSource.replace(/^package:[^/]+\//, '');
    const candidate = path.join(absoluteProjectRoot, 'lib', afterPackage);
    if (fs.existsSync(candidate)) {
      return path.relative(absoluteProjectRoot, candidate).replace(/\\/g, '/');
    }
    return null;
  }

  // Relative dart imports
  return resolveImportPath(importSource, importingFilePath, projectRoot);
}

/**
 * Resolve Go imports within the same module.
 */
function resolveGoImport(importSource, projectRoot) {
  const absoluteProjectRoot = path.resolve(projectRoot);

  // Try to read go.mod to find module name
  const goModPath = path.join(absoluteProjectRoot, 'go.mod');
  if (fs.existsSync(goModPath)) {
    try {
      const goMod = fs.readFileSync(goModPath, 'utf8');
      const moduleMatch = goMod.match(/^module\s+(.+)$/m);
      if (moduleMatch) {
        const moduleName = moduleMatch[1].trim();
        if (importSource.startsWith(moduleName + '/')) {
          const relativePkg = importSource.substring(moduleName.length + 1);
          const pkgDir = path.join(absoluteProjectRoot, relativePkg);
          if (fs.existsSync(pkgDir)) {
            return relativePkg;
          }
        }
      }
    } catch (e) { /* ignore */ }
  }
  return null;
}

/**
 * Resolve Rust mod/use paths: mod foo → foo.rs or foo/mod.rs
 */
function resolveRustImport(importSource, importingFilePath, projectRoot) {
  const absoluteProjectRoot = path.resolve(projectRoot);
  const importingDir = path.dirname(importingFilePath);

  // For mod declarations: look for sibling file or directory
  const parts = importSource.split('::');
  const moduleName = parts[0];

  // Check sibling .rs file
  const siblingFile = path.join(importingDir, moduleName + '.rs');
  if (fs.existsSync(siblingFile)) {
    return path.relative(absoluteProjectRoot, siblingFile).replace(/\\/g, '/');
  }

  // Check directory/mod.rs
  const dirModFile = path.join(importingDir, moduleName, 'mod.rs');
  if (fs.existsSync(dirModFile)) {
    return path.relative(absoluteProjectRoot, dirModFile).replace(/\\/g, '/');
  }

  // Check src/ directory
  const srcFile = path.join(absoluteProjectRoot, 'src', moduleName + '.rs');
  if (fs.existsSync(srcFile)) {
    return path.relative(absoluteProjectRoot, srcFile).replace(/\\/g, '/');
  }

  return null;
}

/**
 * Resolve PHP namespace imports: use App\Models\User → app/Models/User.php
 */
function resolvePhpImport(importSource, projectRoot) {
  const absoluteProjectRoot = path.resolve(projectRoot);
  // Convert namespace to path: App\Models\User → App/Models/User
  const relativePath = importSource.replace(/\\/g, '/');

  // Try direct match
  const candidate = path.join(absoluteProjectRoot, relativePath + '.php');
  if (fs.existsSync(candidate)) {
    return path.relative(absoluteProjectRoot, candidate).replace(/\\/g, '/');
  }

  // Try lowercase first segment (Laravel convention: App → app)
  const parts = relativePath.split('/');
  parts[0] = parts[0].toLowerCase();
  const laravelCandidate = path.join(absoluteProjectRoot, parts.join('/') + '.php');
  if (fs.existsSync(laravelCandidate)) {
    return path.relative(absoluteProjectRoot, laravelCandidate).replace(/\\/g, '/');
  }

  // Try src/ prefix
  const srcCandidate = path.join(absoluteProjectRoot, 'src', relativePath + '.php');
  if (fs.existsSync(srcCandidate)) {
    return path.relative(absoluteProjectRoot, srcCandidate).replace(/\\/g, '/');
  }

  return null;
}

/**
 * Resolve C/C++ #include paths
 */
function resolveCppInclude(includePath, importingFilePath, projectRoot) {
  const absoluteProjectRoot = path.resolve(projectRoot);
  const importingDir = path.dirname(importingFilePath);

  // Local include: #include "file.h" — search relative to current file
  const localCandidate = path.join(importingDir, includePath);
  if (fs.existsSync(localCandidate)) {
    return path.relative(absoluteProjectRoot, localCandidate).replace(/\\/g, '/');
  }

  // Search in include/ directory
  const includeCandidate = path.join(absoluteProjectRoot, 'include', includePath);
  if (fs.existsSync(includeCandidate)) {
    return path.relative(absoluteProjectRoot, includeCandidate).replace(/\\/g, '/');
  }

  // Search in src/ directory
  const srcCandidate = path.join(absoluteProjectRoot, 'src', includePath);
  if (fs.existsSync(srcCandidate)) {
    return path.relative(absoluteProjectRoot, srcCandidate).replace(/\\/g, '/');
  }

  return null;
}

/**
 * Resolve Ruby require_relative paths
 */
function resolveRubyImport(importSource, importingFilePath, projectRoot) {
  const absoluteProjectRoot = path.resolve(projectRoot);
  const importingDir = path.dirname(importingFilePath);

  // require_relative: relative to current file
  const candidate = path.join(importingDir, importSource + '.rb');
  if (fs.existsSync(candidate)) {
    return path.relative(absoluteProjectRoot, candidate).replace(/\\/g, '/');
  }

  // require: search in lib/
  const libCandidate = path.join(absoluteProjectRoot, 'lib', importSource + '.rb');
  if (fs.existsSync(libCandidate)) {
    return path.relative(absoluteProjectRoot, libCandidate).replace(/\\/g, '/');
  }

  return null;
}

module.exports = {
  getLanguageFromExtension,
  resolveImportPath,
  resolveJavaImport,
  resolveDartImport,
  resolveGoImport,
  resolveRustImport,
  resolvePhpImport,
  resolveCppInclude,
  resolveRubyImport,
};
