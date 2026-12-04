import mongoose from "mongoose";

const friendRequestSchema = new mongoose.Schema(
  {
    from: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    to: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    // Added for canonical, direction-independent uniqueness.
    // Optional at schema level so legacy records can be migrated safely.
    pairKey: {
      type: String,
    },
    message: {
      type: String,
      maxlength: 300,
    },
  },
  {
    timestamps: true,
  }
);

friendRequestSchema.pre("validate", function () {
  if (!this.from || !this.to) return;

  this.pairKey = [this.from.toString(), this.to.toString()]
    .sort()
    .join(":");
});

friendRequestSchema.index({ from: 1, to: 1 }, { unique: true });

// The partial index lets legacy documents without pairKey remain readable
// until the explicit backfill migration has been run.
friendRequestSchema.index(
  { pairKey: 1 },
  {
    unique: true,
    name: "friendrequest_pair_unique",
    partialFilterExpression: { pairKey: { $type: "string" } },
  }
);

friendRequestSchema.index({ from: 1 });
friendRequestSchema.index({ to: 1 });

const FriendRequest = mongoose.model("FriendRequest", friendRequestSchema);
export default FriendRequest;
