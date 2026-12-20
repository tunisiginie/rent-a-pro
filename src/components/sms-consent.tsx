/** Opt-in for texts. Unchecked by default; texts only go out when it's checked. */
export function SmsConsent() {
  return (
    <label className="flex items-start gap-2 text-xs text-muted-foreground">
      <input type="checkbox" name="sms_consent" value="yes" className="mt-0.5 size-4 shrink-0" />
      <span>
        Text me updates about this request from Rent a Pro (when a pro accepts, and a check-in after). Msg frequency
        varies. Msg &amp; data rates may apply. Reply STOP to opt out, HELP for help. See our{" "}
        <a href="/terms" className="underline">Terms</a> and <a href="/privacy" className="underline">Privacy Policy</a>.
      </span>
    </label>
  );
}
