// STAGED DEMO PACKAGE, written for Decoy. It is not on npm.
module.exports = (lines) => lines.reduce((sum, { qty, price }) => sum + qty * price, 0).toFixed(2);
