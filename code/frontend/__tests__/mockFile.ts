/**
 * A replacement for `expo-file-system` in the smoke tests (installed by __tests__/setup.ts): a file the app reads and
 * sends. The test only needs to know which file (uri) and what kind (type).
 */
class FakeFile {
  readonly uri: string;
  readonly name: string;
  readonly type: string;

  constructor(uri: string) {
    this.uri = uri;
    this.name = uri.split("/").pop() ?? "";
    this.type = /\.png$/i.test(uri) ? "image/png" : "image/jpeg";
  }
}

export const fileSystemMock = { File: FakeFile };
