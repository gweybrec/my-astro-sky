// Some tests read project files with node:fs / node:path. Vitest 3 pulled Node's types in through its own
// typings; Vitest 4+ does not, so the tests name them here.
/// <reference types="node" />
