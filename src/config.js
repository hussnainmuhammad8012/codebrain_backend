require('dotenv').config();

// Centralized language map: file extension → language identifier
const LANGUAGE_MAP = {
  // JavaScript / TypeScript
  '.js': 'javascript', '.jsx': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript',
  '.ts': 'typescript', '.tsx': 'typescript',
  // Python
  '.py': 'python', '.pyw': 'python',
  // Java
  '.java': 'java',
  // Kotlin
  '.kt': 'kotlin', '.kts': 'kotlin',
  // Dart / Flutter
  '.dart': 'dart',
  // C / C++
  '.c': 'c', '.h': 'c',
  '.cpp': 'cpp', '.cc': 'cpp', '.cxx': 'cpp', '.hpp': 'cpp', '.hh': 'cpp', '.hxx': 'cpp',
  // Go
  '.go': 'go',
  // Rust
  '.rs': 'rust',
  // PHP
  '.php': 'php',
  // Ruby
  '.rb': 'ruby',
  // C#
  '.cs': 'csharp',
  // Swift
  '.swift': 'swift',
  // Scala
  '.scala': 'scala',
  // Lua
  '.lua': 'lua',
  // R
  '.r': 'r', '.R': 'r',
  // Shell
  '.sh': 'shell', '.bash': 'shell', '.zsh': 'shell',
  // Config / markup (parsed with universal fallback for connection mapping)
  '.yaml': 'yaml', '.yml': 'yaml',
  '.json': 'json',
  '.xml': 'xml',
  '.gradle': 'gradle',
  '.cmake': 'cmake',
};

const SUPPORTED_EXTENSIONS = Object.keys(LANGUAGE_MAP);

// Languages that have dedicated tree-sitter parsers
const TREESITTER_LANGUAGES = [
  'javascript', 'typescript', 'python',
  'java', 'cpp', 'c', 'go', 'rust', 'ruby', 'php',
];

// Languages that use the regex-based universal parser
const REGEX_LANGUAGES = [
  'kotlin', 'dart', 'csharp', 'swift', 'scala', 'lua', 'r',
  'shell', 'yaml', 'json', 'xml', 'gradle', 'cmake',
];

module.exports = {
  PORT: process.env.PORT || 3001,

  // --- AI Gateway Providers (all free-tier) ---
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
  GEMINI_MODEL: process.env.GEMINI_MODEL || 'gemini-2.0-flash',

  DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY || '',
  DEEPSEEK_MODEL: process.env.DEEPSEEK_MODEL || 'deepseek-chat',

  GROQ_API_KEY: process.env.GROQ_API_KEY || '',
  GROQ_MODEL: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',

  CEREBRAS_API_KEY: process.env.CEREBRAS_API_KEY || '',
  CEREBRAS_MODEL: process.env.CEREBRAS_MODEL || 'llama-3.3-70b',

  OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY || '',
  OPENROUTER_MODEL: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.3-70b-instruct:free',

  // --- File system ---
  DB_PATH: './codebrain.db',
  SUPPORTED_EXTENSIONS,
  LANGUAGE_MAP,
  TREESITTER_LANGUAGES,
  REGEX_LANGUAGES,

  IGNORED_DIRS: [
    // JavaScript / Node
    'node_modules', '.next', 'dist', 'build', 'coverage', '.nuxt', '.output',
    // Python
    '__pycache__', '.venv', 'venv', 'env', '.env', '.tox', '.mypy_cache', '.pytest_cache',
    // Java / Kotlin / Android
    'target', '.gradle', '.idea', '.settings', 'bin', 'out',
    // Dart / Flutter
    '.dart_tool', '.flutter-plugins', '.flutter-plugins-dependencies',
    // C / C++
    'cmake-build-debug', 'cmake-build-release', 'CMakeFiles',
    // Go
    'vendor',
    // Rust
    // ('target' is already listed above for Java)
    // PHP
    // ('vendor' is already listed above for Go)
    // Ruby
    '.bundle',
    // C#
    'obj', 'packages',
    // General
    '.git', '.svn', '.hg', '.DS_Store',
    '.vscode', '.idea',
  ],

  MAX_FILE_SIZE_BYTES: 500000,
  UPLOAD_DIR: './uploads',
  CLONE_DIR: './clones',
};
