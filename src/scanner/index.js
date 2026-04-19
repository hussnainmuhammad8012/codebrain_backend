const fs = require('fs');
const path = require('path');
const { parseFile } = require('../parser');
const { SUPPORTED_EXTENSIONS, IGNORED_DIRS } = require('../config');

function getAllFiles(dirPath, fileList = []) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.includes(entry.name)) continue;
      getAllFiles(path.join(dirPath, entry.name), fileList);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (SUPPORTED_EXTENSIONS.includes(ext)) {
        fileList.push(path.join(dirPath, entry.name));
      }
    }
  }

  return fileList;
}

function scanProject(projectRoot) {
  if (!fs.existsSync(projectRoot)) {
    throw new Error(`Project path does not exist: ${projectRoot}`);
  }

  const allFilePaths = getAllFiles(projectRoot);
  const parsedFiles = [];
  const errors = [];

  for (const filePath of allFilePaths) {
    try {
      const parsed = parseFile(filePath, projectRoot);
      if (parsed) parsedFiles.push(parsed);
    } catch (e) {
      errors.push(`Failed to parse ${filePath}: ${e.message}`);
    }
  }

  return { parsedFiles, errors };
}

module.exports = { scanProject };
