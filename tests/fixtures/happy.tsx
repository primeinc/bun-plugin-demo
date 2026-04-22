export function greet(name: string): string {
  return `Hello ${name} — foo was here, and so was another foo.`;
}

const user: { foo: string } = { foo: "friend" };
console.log(greet(user.foo));
