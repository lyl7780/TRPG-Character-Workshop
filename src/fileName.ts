// Keep each user-supplied part bounded without splitting a surrogate pair.
export const filePart = (value: string) =>
  Array.from(
    value
      .replace(
        /[<>:"/\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g,
        "_",
      )
      .trim()
      .replace(/^[. ]+|[. ]+$/g, ""),
  )
    .slice(0, 36)
    .join("");
