import mongoose from "mongoose";

export const connectDB = async () => {
  try {
    const mongoUri =
      process.env.MONGODB_CONNECTIONSTRING || process.env.MONGODB_URI;

    if (!mongoUri) {
      throw new Error(
        "Thiếu MONGODB_CONNECTIONSTRING hoặc MONGODB_URI trong .env"
      );
    }

    await mongoose.connect(mongoUri);
    console.log("Liên kết CSDL thành công!");
  } catch (error) {
    console.log("Lỗi khi kết nối CSDL:", error);
    process.exit(1);
  }
};
