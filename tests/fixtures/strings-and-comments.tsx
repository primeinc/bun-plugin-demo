// This comment mentions foo once.
/* And this block mentions foo twice: foo foo. */
export const quoted = "foo inside a string literal";
export const template = `templated foo ${42}`;
console.log(quoted, template);
