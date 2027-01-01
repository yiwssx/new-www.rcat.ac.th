import { useId } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import {
  emptyPersonnelProfile,
  fieldKeys,
  personnelFields,
  profileChoices,
  verificationStates,
  type PersonnelProfile,
  type PersonnelFact,
  type PersonnelField,
  type VerificationState
} from "../../../shared/personnelProfile";

type Props = {
  current?: PersonnelProfile;
  reviewRequired?: boolean;
  value?: PersonnelProfile;
  onChange: (value: PersonnelProfile | undefined) => void;
  busy: boolean;
  error?: string;
};

export default function PersonnelProfileFields({ current, reviewRequired, value, onChange, busy, error }: Props) {
  const id = useId();
  if (!value)
    return (
      <Stack spacing={1}>
        {reviewRequired && <Alert severity="warning">ข้อมูลเดิมมีการเปลี่ยนแปลง ระงับการเผยแพร่จนกว่าจะตรวจสอบอีกครั้ง</Alert>}
        {current &&
          fieldKeys.map((k) => (
            <Typography variant="body2" key={k} sx={{ overflowWrap: "anywhere" }}>
              {personnelFields[k]} • {current[k].value || verificationStates[current[k].state]}
            </Typography>
          ))}
        <Button
          disabled={busy}
          variant="outlined"
          type="button"
          onClick={() => onChange(current ? { ...current, publish: false } : emptyPersonnelProfile())}
        >
          {current ? "ตรวจทานข้อมูลบุคลากร" : "แยกข้อมูลตามหลักฐาน HR"}
        </Button>
      </Stack>
    );
  function update(key: PersonnelField, fact: PersonnelFact) {
    if (!value) return;
    // Changing an upstream classification must never silently attest an old rank.
    const next = { ...value, [key]: fact, publish: false };
    if (key === "legalEmploymentStatus" || key === "formalPosition") {
      next.academicRank = { state: "unknown", value: null };
      next.positionLevel = { state: "unknown", value: null };
    }
    onChange(next);
  }
  return (
    <Stack
      spacing={2}
      component="fieldset"
      sx={{ minWidth: 0, m: 0, p: 1.5, border: 1, borderColor: "divider", borderRadius: 1 }}
    >
      <Typography component="legend">ข้อมูลตามหลักฐาน HR</Typography>
      <Alert severity="info">
        เลือก “ตรวจสอบแล้ว” เมื่อมีคำสั่งหรือสัญญายืนยันเท่านั้น หากไม่มีหลักฐานให้เลือก “รอตรวจสอบ” ห้ามใส่เลขเอกสารหรือข้อมูลติดต่อ
      </Alert>
      {fieldKeys.map((key) => {
        const fact = value[key];
        const choices = profileChoices(key, value);
        const label = personnelFields[key];
        const invalid = Boolean(fact.value && choices && !choices.includes(fact.value));
        return (
          <Stack key={key} spacing={1}>
            <TextField
              select
              slotProps={{ select: { native: true } }}
              id={id + "-state-" + key}
              label={"สถานะ • " + label}
              value={fact.state}
              disabled={busy}
              onChange={(e) => update(key, { state: e.target.value as VerificationState, value: null })}
            >
              {Object.entries(verificationStates).map(([state, text]) => (
                <option
                  key={state}
                  value={state}
                  disabled={
                    (state === "verified" && choices?.length === 0) ||
                    (state === "none_confirmed" &&
                      ((key !== "academicRank" && key !== "positionLevel") || choices?.length === 0)) ||
                    (state === "not_applicable" &&
                      (key === "legalEmploymentStatus" ||
                        key === "personnelGroup" ||
                        (key === "academicRank" && Boolean(choices?.length))))
                  }
                >
                  {text}
                </option>
              ))}
            </TextField>
            {fact.state === "verified" &&
              (choices ? (
                <TextField
                  select
                  slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
                  id={id + "-value-" + key}
                  label={label}
                  value={fact.value ?? ""}
                  disabled={busy}
                  required
                  error={invalid}
                  helperText={invalid ? "เลือกค่าให้ตรงกับประเภทและตำแหน่ง หรือเปลี่ยนสถานะ" : undefined}
                  onChange={(e) => update(key, { state: "verified", value: e.target.value || null })}
                >
                  <option value="">เลือกตามหลักฐาน</option>
                  {invalid && (
                    <option value={fact.value ?? ""} disabled>
                      {fact.value}
                    </option>
                  )}
                  {choices.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </TextField>
              ) : (
                <TextField
                  required
                  id={id + "-value-" + key}
                  label={label}
                  value={fact.value ?? ""}
                  disabled={busy}
                  slotProps={{ htmlInput: { maxLength: 160 } }}
                  onChange={(e) => update(key, { state: "verified", value: e.target.value || null })}
                />
              ))}
          </Stack>
        );
      })}
      <FormControlLabel
        control={
          <Checkbox
            checked={value.publish}
            disabled={busy || !(value.personnelGroup.value || value.formalPosition.value)}
            onChange={(e) => onChange({ ...value, publish: e.target.checked })}
          />
        }
        label="อนุญาตให้แสดงเฉพาะกลุ่ม ตำแหน่ง วิทยฐานะหรือระดับที่ตรวจสอบแล้วบนเว็บไซต์"
      />
      <Typography variant="body2">หากไม่เลือก เว็บไซต์จะซ่อนข้อมูลเหล่านี้รวมถึงข้อความเดิม สถานะการจ้างใช้ภายในเท่านั้น</Typography>
      {error && (
        <Alert severity="error" role="alert">
          {error}
        </Alert>
      )}
      <Button disabled={busy} type="button" onClick={() => onChange(undefined)}>
        ยกเลิกการแก้ไขข้อมูล HR
      </Button>
    </Stack>
  );
}
