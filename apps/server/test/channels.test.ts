import { strict as assert } from "node:assert";
import { test } from "node:test";
import { apply, channelById } from "../../../shared/engine.js";
import { HOTEL_CHANNELS, dinerFloor, withChannels } from "../../../shared/sample.js";
import { Rooms } from "../src/rooms.js";

const T0 = Date.UTC(2026, 10, 28, 23, 42);

test("channels: configured Telegram groups become team chats in the team room only", () => {
  const rooms = new Rooms(() => T0, ["kitchen", "housekeeping", "spa"]);
  const team = rooms.floor("GRAND", "floor", true).floor;
  assert.equal(channelById(team, "kitchen")?.name, "Kitchen", "the venue's own channel keeps its name");
  assert.equal(channelById(team, "housekeeping")?.icon, "housekeeping", "a known hotel team brings its icon");
  assert.equal(channelById(team, "rooms")?.id, "housekeeping", "and its spoken aliases");
  assert.equal(channelById(team, "spa")?.name, "Spa", "an unknown id becomes a plain chat");

  const sent = apply(team, { type: "message", channel: "housekeeping", text: "Room 412 needs towels" }, T0);
  assert.deepEqual(sent.effects.map((effect) => effect.channel), ["housekeeping"]);

  const practice = rooms.floor("device-one", "floor", false).floor;
  assert.equal(channelById(practice, "housekeeping"), undefined, "a private practice room keeps the sample channels");
});

test("channels: withChannels adds nothing twice and leaves a floor alone when nothing is new", () => {
  const floor = dinerFloor(T0);
  assert.equal(withChannels(floor, ["kitchen", "bar"]), floor);
  const hotel = withChannels(floor, HOTEL_CHANNELS.map((channel) => channel.id));
  assert.deepEqual(hotel.channels.map((channel) => channel.id), ["kitchen", "bar", "manager", "host", "frontdesk", "housekeeping", "concierge", "maintenance"]);
});
