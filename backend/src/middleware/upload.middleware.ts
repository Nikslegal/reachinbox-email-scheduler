
import multer from "multer";
import path from "path";

export const uploadRecipientsFile = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
  },

  fileFilter: (req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();

    if (![".csv", ".txt"].includes(extension)) {
      return callback(
        new Error("Only CSV and TXT files are allowed")
      );
    }

    callback(null, true);
  },
});
