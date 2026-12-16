// `expo-file-system` is a native Expo module. The live tests run in Node, so this stub gives `new File(uri)` the same
// shape the app relies on (a Blob that can be appended to a FormData), reading the bytes of a `file://` path on disk.
const fs = require("fs");
const path = require("path");
const { fileURLToPath } = require("url");

const TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".pdf": "application/pdf" };

class File extends Blob {
  constructor(uri) {
    const file = fileURLToPath(uri);
    super([fs.readFileSync(file)], { type: TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream" });
    this.uri = uri;
    this.name = path.basename(file);
  }
}

module.exports = { File };
