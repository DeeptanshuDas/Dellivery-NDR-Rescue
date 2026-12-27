export const script = (lang: string, outputs: string[]) =>
  outputs.length > 0 &&
  outputs.every((s) =>
    lang === "hi"
      ? /\p{Script=Devanagari}/u.test(s)
      : lang === "ta"
        ? /\p{Script=Tamil}/u.test(s)
        : /[a-z]/i.test(s),
  );
