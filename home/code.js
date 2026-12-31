/** Package text in a code span: nothing inside one becomes a mention, a link or formatting. */
export const code = (text) => {
  const plain = String(text ?? '').replace(/[`\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').slice(0, 300).trim();
  return plain ? `\`${plain}\`` : '`?`';
};
