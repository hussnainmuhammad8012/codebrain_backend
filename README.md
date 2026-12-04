# CodeBrain Backend

The CodeBrain backend is the local analysis and intelligence service for the CodeBrain desktop application. It scans a selected codebase, parses supported source files, builds a navigable code relationship graph, and exposes APIs for graph exploration, AI-assisted discussion, project sessions, decisions, perspectives, and reports.

## Core capabilities

- Import and scan a local project archive
- Parse supported source files using Tree-sitter where available and language-specific fallback parsers for other formats
- Extract code structures and relationships for graph construction
- Persist project and graph data in a local SQLite database
- Expose graph, analysis, chat, AI gateway, session, decision, perspective, and report APIs
- Maintain a WebSocket channel for live client updates
- Route AI requests through configurable provider integrations

The parser configuration includes JavaScript/TypeScript, Python, Java, C/C++, Go, Rust, Ruby, PHP, Dart, Kotlin, C#, Swift, Scala, Lua, shell, YAML, JSON, XML, Gradle, and CMake. Actual extraction depth varies by parser and language.

## Architecture

- `src/parser/` — language detection and source parsing
- `src/graph/` — graph building, storage, and analysis
- `src/scanner/` and `src/watcher/` — project scanning and file-change handling
- `src/llm/` — provider adapters and AI gateway
- `src/perspectives/` — perspective/lens logic
- `src/routes/` — Express API endpoints
- `src/config.js` — supported languages, paths, and runtime configuration

## Technology

- Node.js and Express
- SQLite via better-sqlite3
- Tree-sitter language parsers and Babel parsing utilities
- WebSockets
- Optional Gemini, DeepSeek, Groq, Cerebras, and OpenRouter API integrations

## Requirements

- Node.js (LTS recommended)
- npm
- API keys only for the AI providers you intend to use

## Run locally

```bash
npm ci
```

Create a local `.env` file using `.env.example`, add only the provider keys you intend to use, then start the service:

```bash
npm run dev
```

The default API and WebSocket port is `3001`. The service uses a local `codebrain.db` SQLite file and creates upload/clone working directories at runtime. These files contain local project state and should remain outside version control.

## Security and data handling

CodeBrain can process source code supplied by the user. Treat imported repositories, uploaded archives, local database files, and AI provider requests as potentially sensitive. Do not upload proprietary code to hosted providers without authorization. Keep API keys in local environment variables and review archive handling, access controls, and upload limits before exposing the service beyond localhost.

## Companion application

The desktop UI is maintained in [CodeBrain Frontend](https://github.com/hussnainmuhammad8012/codebrain_frontend). It packages the React/Vite interface with Electron and connects to this backend.

## Project status

CodeBrain is a personal software-engineering project exploring codebase understanding through structural parsing, graph-based navigation, and AI-assisted analysis. Features and language support should be evaluated against the current implementation rather than assumed to be complete for every language or repository.
