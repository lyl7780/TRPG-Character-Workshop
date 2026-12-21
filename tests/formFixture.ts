import { PDFDocument, degrees } from "pdf-lib";

// Generated locally so the tests don't need a user's character sheet.
export async function formFixture(count = 0) {
  const pdf = await PDFDocument.create();
  const a = pdf.addPage([612, 792]);
  const b = pdf.addPage([492, 600]);
  b.setRotation(degrees(90));
  const form = pdf.getForm();
  const role = form.createTextField("Traveler.Name");
  role.enableRequired();
  for (const page of [a, b])
    role.addToPage(page, { x: 32, y: 520, width: 180, height: 32 });
  const die = form.createTextField("Roll");
  die.enableReadOnly();
  die.addToPage(a, { x: 260, y: 520, width: 86, height: 32 });
  const short = form.createTextField("Tag");
  short.setMaxLength(6);
  short.addToPage(a, { x: 380, y: 520, width: 154, height: 32 });
  const notes = form.createTextField("Details");
  notes.enableMultiline();
  notes.addToPage(b, { x: 40, y: 370, width: 360, height: 106 });
  for (let i = 1; i <= 3; i++) {
    const mark = form.createCheckBox("Mark." + i);
    mark.addToPage(i < 3 ? a : b, { x: 42 * i, y: 310, width: 18, height: 18 });
  }
  for (let i = 0; i < count; i++) {
    const field = form.createTextField("Entry." + i);
    const page = i < 96 ? a : b,
      j = i % 96;
    field.addToPage(page, {
      x: 25 + (j % 8) * 52,
      y: 24 + Math.floor(j / 8) * 24,
      width: 43,
      height: 20,
      borderWidth: 0,
    });
  }
  return pdf.save();
}
