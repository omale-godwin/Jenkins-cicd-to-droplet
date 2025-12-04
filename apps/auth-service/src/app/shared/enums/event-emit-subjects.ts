import { registerEnumType } from "@nestjs/graphql";

export enum EventEmittingSubjects {
  SAVE_OTP_EVENT = "save-otp",
  ENOCH_NEWUSER_GIFTCARD = "enoch-newuser-giftcard",
}

registerEnumType(EventEmittingSubjects, {
  name: "EventEmittingSubjects",
});
