// Open Library, as far as the app asks it: one search and any cover.
import sharp from "sharp";

export const BOOKS_PATH = "/books";

export const fakeSearch = {
  docs: [
    { key: "/works/OL17930368W", title: "Atomic Habits", author_name: ["James Clear"], first_publish_year: 2018, cover_i: 12539702 },
    { key: "/works/OL27965824W", title: "Atomic Habits Workbook", author_name: ["James Clear"], first_publish_year: 2024 },
  ],
};

export const fakeCover = () => sharp({ create: { width: 200, height: 300, channels: 3, background: "#b45309" } }).jpeg().toBuffer();
