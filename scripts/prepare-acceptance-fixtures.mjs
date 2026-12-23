import fs from 'node:fs/promises';import path from 'node:path';import {ROOT} from '../src/config.mjs';
// Deliberately slow to transfer over the shaped link; never bundled into the application.
const file=path.join(ROOT,'tests/fixtures/generated-cancel.pdf');const data=Buffer.alloc(2*1024*1024);data.write('%PDF-1.4\n');await fs.writeFile(file,data);console.log('Prepared generated cancellation fixture.');
