import fs from 'node:fs';
import path from 'node:path';
import iconv from 'iconv-lite';

export function prepareFixtures(tmpDir) {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  fs.mkdirSync(tmpDir, { recursive: true });

  const write = (name, content) => {
    const file = path.join(tmpDir, name);
    fs.writeFileSync(file, content, 'utf8');
    return file;
  };

  // Demo pair from examples/ (used for workspace screenshots and long-diff tests).
  const examplesDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../examples');
  const demoLeft = path.join(tmpDir, 'release-notes-v2.4.md');
  const demoRight = path.join(tmpDir, 'release-notes-v2.5.md');
  fs.copyFileSync(path.join(examplesDir, 'release-notes-v2.4.md'), demoLeft);
  fs.copyFileSync(path.join(examplesDir, 'release-notes-v2.5.md'), demoRight);

  // Long single lines: both panes must stay visible, scroll horizontally on
  // their own, and keep vertical scrolling / row alignment in sync.
  const longLeftLine = `L${'很长的一行内容用来测试横向滚动与固定行号 '.repeat(8)} END_LEFT`;
  const longRightLine = `R${'很长的一行内容用来测试横向滚动与固定行号 '.repeat(8)} END_RIGHT`;
  const longLeft = write(
    'long-left.txt',
    `${Array.from({ length: 60 }, (_, i) => (i + 1 === 20 ? longLeftLine : `line ${i + 1}`)).join('\n')}\n`,
  );
  const longRight = write(
    'long-right.txt',
    `${Array.from({ length: 60 }, (_, i) => (i + 1 === 20 ? longRightLine : `line ${i + 1}`)).join('\n')}\n`,
  );

  // Simple pair: one modified line + one inserted line, with context lines.
  const alpha = write('alpha.txt', '# 项目清单\n苹果\n香蕉\n橙子\n葡萄\n');
  const beta = write('beta.txt', '# 项目清单\n苹果\n香蕉\n草莓\n葡萄\n西瓜\n');

  // Differences that disappear under ignoreCase + ignoreWhitespace.
  const ignoreLeft = write('ignore-left.txt', 'Hello   World\nSecond Line\nThird Line\n');
  const ignoreRight = write('ignore-right.txt', 'hello world\nSecond Line\nThird Line\n');

  // Trailing newline difference only.
  const eofA = write('eof-a.txt', 'line one\nline two\n');
  const eofB = write('eof-b.txt', 'line one\nline two');

  // GBK + CRLF on the left; UTF-8 + LF on the right.
  const gbkLeft = path.join(tmpDir, 'gbk-left.txt');
  fs.writeFileSync(gbkLeft, iconv.encode('第一行\r\n第二行\r\n第三行\r\n', 'gbk'));
  const gbkRight = write('gbk-right.txt', '第一行\n第二行（已修改）\n第三行\n');

  return {
    tmpDir,
    demoLeft,
    demoRight,
    longLeft,
    longRight,
    alpha,
    beta,
    ignoreLeft,
    ignoreRight,
    eofA,
    eofB,
    gbkLeft,
    gbkRight,
  };
}
