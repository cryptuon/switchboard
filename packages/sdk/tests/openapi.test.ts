import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parse } from 'yaml';

it('documents every SDK fetch method and path in the Customer API', () => {
  const { paths } = parse(
    readFileSync(
      resolve(__dirname, '../../services/customer-api/openapi.yaml'),
      'utf8'
    )
  );
  const source = readFileSync(resolve(__dirname, '../src/index.ts'), 'utf8');
  // Match path parameters by position since SDK and Express names can differ.
  const operations = Object.entries(paths).flatMap(([path, methods]) =>
    Object.keys(methods).map(
      method => `${method} ${path.replace(/\{[^}]+\}/g, '{}')}`
    )
  );
  const calls = source.match(/\bfetch\s*\(/g) || [];
  const requests = source.matchAll(
    /\bfetch\s*\(\s*`\$\{this\.apiServiceUrl\}([^`]+)`([^)]*)\)/g
  );
  const checked = Array.from(requests, ([, path, options]) => {
    const method = options.match(/method:\s*['"](\w+)['"]/)?.[1] || 'GET';
    return `${method.toLowerCase()} ${path.replace(/\$\{[^}]+\}/g, '{}')}`;
  });
  expect(checked.length).toBeGreaterThan(0);
  expect(checked).toHaveLength(calls.length);
  expect(operations).toEqual(expect.arrayContaining(checked));
});
