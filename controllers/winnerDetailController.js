import mongoose from "mongoose";
import Group from "../models/Group.js";
import Member from "../models/Member.js";
import WinnerHistory from "../models/WinnerHistory.js";

/* =========================================================
   ADMIN: "Auction Winner Detail"
   The admin types the rows that members see in their
   "Auction winner history" page. Nothing is filled automatically.
========================================================= */

const DATE_RE = /^\d{2}-\d{2}-\d{4}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const money = (v) => Math.max(0, Number(v) || 0);

const toMs = (d, t) => {
  const [dd, mm, yy] = String(d || "").split("-").map(Number);
  const [h, m] = String(t || "").split(":").map(Number);
  return new Date(yy || 0, (mm || 1) - 1, dd || 1, h || 0, m || 0).getTime();
};

const loadGroup = async (id) => {
  if (!id || !mongoose.Types.ObjectId.isValid(String(id))) return null;
  return Group.findById(id).lean();
};

const readFields = (b) => {
  const auctionDate = String(b.auctionDate || "").trim();
  const auctionTime = String(b.auctionTime || "").trim();
  if (!DATE_RE.test(auctionDate)) return { error: "Date must be DD-MM-YYYY" };
  if (!TIME_RE.test(auctionTime)) return { error: "Time must be HH:MM (24 hour)" };
  return {
    fields: {
      auctionDate,
      auctionTime,
      auctionNo: Math.max(0, parseInt(b.auctionNo, 10) || 0),
      bidAmount: money(b.bidAmount),
      prizedAmount: money(b.prizedAmount),
      winnerTicket: String(b.winnerTicket || "").trim(),
    },
  };
};

export const listEntries = async (req, res) => {
  try {
    const group = await loadGroup(req.query.groupId);
    if (!group) return res.status(404).json({ success: false, message: "Group not found" });
    const rows = await WinnerHistory.find({ groupId: group._id }).lean();
    rows.sort((a, b) => toMs(b.auctionDate, b.auctionTime) - toMs(a.auctionDate, a.auctionTime));
    res.json({ success: true, entries: rows });
  } catch (err) {
    console.error("WINNER DETAIL LIST ERROR:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

export const listSeats = async (req, res) => {
  try {
    const group = await loadGroup(req.query.groupId);
    if (!group) return res.status(404).json({ success: false, message: "Group not found" });
    const seats = (group.members || []).filter((m) => m.groupMemberId);
    const people = await Member.find(
      { userid: { $in: [...new Set(seats.map((m) => String(m.memberId)))] } },
      { userid: 1, username: 1 }
    ).lean();
    const name = {};
    people.forEach((p) => (name[String(p.userid)] = p.username || ""));
    const out = seats
      .map((m) => ({ groupMemberId: String(m.groupMemberId), memberName: name[String(m.memberId)] || "" }))
      .sort((a, b) => a.groupMemberId.localeCompare(b.groupMemberId, undefined, { numeric: true }));
    res.json({ success: true, seats: out });
  } catch (err) {
    console.error("WINNER DETAIL SEATS ERROR:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

export const createEntry = async (req, res) => {
  try {
    const group = await loadGroup(req.body.groupId);
    if (!group) return res.status(404).json({ success: false, message: "Group not found" });
    const { fields, error } = readFields(req.body);
    if (error) return res.status(400).json({ success: false, message: error });
    const doc = await WinnerHistory.create({ ...fields, groupId: group._id, groupCode: String(group.groupId) });
    res.status(201).json({ success: true, entry: doc });
  } catch (err) {
    console.error("WINNER DETAIL CREATE ERROR:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

export const updateEntry = async (req, res) => {
  try {
    const { fields, error } = readFields(req.body);
    if (error) return res.status(400).json({ success: false, message: error });
    const doc = await WinnerHistory.findByIdAndUpdate(req.params.id, { $set: fields }, { new: true });
    if (!doc) return res.status(404).json({ success: false, message: "Entry not found" });
    res.json({ success: true, entry: doc });
  } catch (err) {
    console.error("WINNER DETAIL UPDATE ERROR:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

export const deleteEntry = async (req, res) => {
  try {
    const doc = await WinnerHistory.findByIdAndDelete(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: "Entry not found" });
    res.json({ success: true });
  } catch (err) {
    console.error("WINNER DETAIL DELETE ERROR:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

/* one member's own bid / prized amount (matched by groupMemberId) */
export const setMemberAmount = async (req, res) => {
  try {
    const doc = await WinnerHistory.findById(req.params.id);
    if (!doc) return res.status(404).json({ success: false, message: "Entry not found" });
    const group = await loadGroup(doc.groupId);
    const gm = String(req.body.groupMemberId || "").trim();
    if (!group || !(group.members || []).some((m) => String(m.groupMemberId) === gm)) {
      return res.status(400).json({ success: false, message: "That Group Member ID is not in this group" });
    }
    doc.overrides = (doc.overrides || []).filter((o) => o.groupMemberId !== gm);
    doc.overrides.push({ groupMemberId: gm, bidAmount: money(req.body.bidAmount), prizedAmount: money(req.body.prizedAmount) });
    await doc.save();
    res.json({ success: true, entry: doc });
  } catch (err) {
    console.error("WINNER DETAIL MEMBER SET ERROR:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

export const resetMemberAmount = async (req, res) => {
  try {
    const doc = await WinnerHistory.findByIdAndUpdate(
      req.params.id,
      { $pull: { overrides: { groupMemberId: String(req.params.groupMemberId) } } },
      { new: true }
    );
    if (!doc) return res.status(404).json({ success: false, message: "Entry not found" });
    res.json({ success: true, entry: doc });
  } catch (err) {
    console.error("WINNER DETAIL MEMBER RESET ERROR:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};
