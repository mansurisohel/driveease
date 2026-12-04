import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

let transporter;
const configured = () => Boolean(env.smtp.host && env.smtp.user && env.smtp.pass);

function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.smtp.host, port: env.smtp.port, secure: env.smtp.secure,
      auth: { user: env.smtp.user, pass: env.smtp.pass },
    });
  }
  return transporter;
}

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

const layout = (title, body) => `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px;">
<table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:14px;overflow:hidden;">
<tr><td style="background:#0a1628;padding:20px 28px;color:#fff;font-size:22px;font-weight:800;">Drive<span style="color:#fb923c;font-style:italic;">Ease</span></td></tr>
<tr><td style="padding:28px;color:#1e293b;font-size:15px;line-height:1.6;"><h2 style="margin:0 0 12px;color:#0a1628;">${esc(title)}</h2>${body}</td></tr>
<tr><td style="padding:16px 28px;background:#f8fafc;color:#94a3b8;font-size:12px;">This is an automated message from DriveEase. Payments on this platform are simulated demo transactions.</td></tr>
</table></td></tr></table></body></html>`;

const bookingRows = (b) => `<table cellpadding="6" style="font-size:14px;margin:12px 0;">
<tr><td>Booking ID</td><td><b>${esc(b.id)}</b></td></tr>
<tr><td>Car</td><td>${esc(b.carBrand)} ${esc(b.carModel)}</td></tr>
<tr><td>Pickup</td><td>${esc(b.pickupDate)}${b.pickupTime ? ' ' + esc(b.pickupTime) : ''} — ${esc(b.pickupLocation)}</td></tr>
<tr><td>${b.bookingType === 'hourly' ? 'Duration' : 'Return'}</td><td>${b.bookingType === 'hourly' ? esc(b.hours) + ' hours' : esc(b.returnDate)}</td></tr>
<tr><td>Total</td><td><b>${inr(b.totalPrice)}</b></td></tr></table>`;

export const templates = {
  welcome: (u) => ({ subject: 'Welcome to DriveEase!', html: layout(`Welcome, ${u.name}!`, '<p>Your account is ready. Browse our fleet and book your next ride in minutes.</p>') }),
  bookingReceived: (b) => ({ subject: `Payment received — booking ${b.id}`, html: layout('Payment confirmed (demo)', `<p>Thanks! Your simulated payment was successful and your booking is awaiting owner confirmation.</p>${bookingRows(b)}`) }),
  bookingConfirmed: (b) => ({ subject: `Booking confirmed — ${b.id}`, html: layout('Your booking is confirmed', `<p>Good news — the owner approved your booking.</p>${bookingRows(b)}`) }),
  bookingCancelled: (b) => ({ subject: `Booking cancelled — ${b.id}`, html: layout('Booking cancelled', `<p>Your booking has been cancelled.${b.cancelReason ? ' Reason: ' + esc(b.cancelReason) : ''}</p>${bookingRows(b)}${b.paymentStatus === 'refunded' ? '<p>The simulated payment has been marked as refunded.</p>' : ''}`) }),
  passwordReset: (name, link) => ({ subject: 'Reset your DriveEase password', html: layout('Password reset', `<p>Hi ${esc(name)}, use the button below to choose a new password. The link expires in 30 minutes.</p><p><a href="${esc(link)}" style="background:#2563eb;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;">Reset password</a></p><p>If you did not request this, ignore this email.</p>`) }),
};

/** Fire-and-forget: email problems must never break an API request. */
export async function sendMail(to, { subject, html }) {
  if (!to) return false;
  if (!configured()) {
    if (!env.isProd) console.log(`[mail:skipped — SMTP not configured] to=${to} subject="${subject}"`);
    return false;
  }
  try {
    await getTransporter().sendMail({ from: env.smtp.from, to, subject, html });
    return true;
  } catch (err) {
    console.error('[mail:error]', err.message);
    return false;
  }
}
