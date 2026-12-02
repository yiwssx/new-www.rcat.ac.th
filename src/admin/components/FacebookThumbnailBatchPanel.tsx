import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { invalidateAdminListQueries } from "../../features/admin-pagination";
import {
  FACEBOOK_THUMBNAIL_BATCH_LIMIT,
  parseFacebookThumbnailBatch,
  prepareFacebookThumbnailBatch,
  summarizeFacebookThumbnailBatch,
  type FacebookThumbnailBatchResult
} from "../../features/cms-media/facebookThumbnailBatch";
import {
  appSwal,
  showBlockingLoading,
  showErrorResult,
  showSuccessResult,
  updateBlockingLoading
} from "../../utils/swal";

const loadingTitle = "กำลังเตรียมภาพปก Facebook";

export default function FacebookThumbnailBatchPanel() {
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [input, setInput] = useState("");
  const [results, setResults] = useState<FacebookThumbnailBatchResult[]>([]);
  const [running, setRunning] = useState(false);
  const [inputError, setInputError] = useState("");
  const operationLock = useRef(false);
  const summary = summarizeFacebookThumbnailBatch(results);

  async function runBatch() {
    if (operationLock.current) return;
    operationLock.current = true;
    setRunning(true);
    setInputError("");

    try {
      let rows = results;
      if (!rows.length) {
        try {
          rows = parseFacebookThumbnailBatch(input).map<FacebookThumbnailBatchResult>((row) => ({
            ...row,
            status: "pending"
          }));
        } catch (error) {
          setInputError(error instanceof Error ? error.message : "ข้อมูลไม่ถูกต้อง");
          return;
        }
      }
      const before = summarizeFacebookThumbnailBatch(rows);
      const remaining = before.total - before.ready;
      if (!remaining) return;
      const confirmation = await appSwal.fire({
        icon: "question",
        title: "เตรียมภาพปก Facebook แบบชุด?",
        text: `สร้างภาพปก ${remaining} รายการในคลังสื่อเท่านั้น ไม่สร้างหรือเผยแพร่ข่าว`,
        showCancelButton: true,
        confirmButtonText: "เริ่มเตรียม",
        cancelButtonText: "ยกเลิก"
      });
      if (!confirmation.isConfirmed) return;

      setResults(rows);
      showBlockingLoading(loadingTitle, "กำลังเริ่มสร้างภาพปก...");
      const outcome = await prepareFacebookThumbnailBatch(rows, {
        onProgress: (next) => {
          setResults(next);
          const progress = summarizeFacebookThumbnailBatch(next);
          const complete = progress.ready + progress.failed;
          updateBlockingLoading(
            loadingTitle,
            `${Math.round((complete / progress.total) * 100)}% • พร้อม ${progress.ready}/${progress.total} • ไม่สำเร็จ ${progress.failed} • รอ ${progress.pending}`
          );
        }
      });
      setResults(outcome.results);
      await invalidateAdminListQueries(queryClient, "media");
      await appSwal.close();

      if (outcome.summary.ready === outcome.summary.total) {
        await showSuccessResult("เตรียมภาพปกครบแล้ว", `พร้อม ${outcome.summary.ready} รายการ คัดลอกผลลัพธ์เพื่อนำเข้าข่าวได้`);
      } else {
        await appSwal.fire({
          icon: "warning",
          title: outcome.authStopped ? "หยุดชุดภาพปก: ต้องยืนยันสิทธิ์" : "ภาพปกยังไม่ครบ",
          text: `พร้อม ${outcome.summary.ready}/${outcome.summary.total} รายการ ยังไม่ควรนำเข้าข่าว กรุณาคัดลอกผลลัพธ์ไว้และลองใหม่เฉพาะรายการที่เหลือ`,
          confirmButtonText: "ตกลง"
        });
      }
    } catch (error) {
      await appSwal.close();
      await showErrorResult("ไม่สามารถเตรียมภาพปกแบบชุดได้", error, "กรุณาลองใหม่อีกครั้ง");
    } finally {
      setRunning(false);
      operationLock.current = false;
    }
  }

  return (
    <Box sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2, p: 1.5 }}>
      <Button
        variant="outlined"
        fullWidth
        aria-expanded={expanded}
        aria-controls="facebook-thumbnail-batch-fields"
        disabled={running}
        onClick={() => setExpanded((value) => !value)}
      >
        เตรียมภาพปก Facebook แบบชุด
      </Button>
      <Box id="facebook-thumbnail-batch-fields">
        {expanded && (
          <Stack spacing={1.5} sx={{ mt: 1.5 }}>
            <Typography variant="body2" color="text.secondary">
              สร้างภาพจาก URL โพสต์หรือ Reel ผ่านคลังสื่อเดิมก่อนนำเข้าข่าว รองรับสูงสุด {FACEBOOK_THUMBNAIL_BATCH_LIMIT} รายการ
              และไม่เปลี่ยนแปลงข่าวเดิม
            </Typography>
            <TextField
              label="รายการภาพปก (JSON)"
              multiline
              minRows={4}
              maxRows={10}
              value={input}
              disabled={running || results.length > 0}
              error={Boolean(inputError)}
              helperText={
                inputError || 'ตัวอย่าง: [{"n":1,"sourceUrl":"https://www.facebook.com/rcat/posts/123","title":"ชื่อข่าว"}]'
              }
              onChange={(event) => {
                setInput(event.target.value);
                setInputError("");
              }}
              fullWidth
            />
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
              <Button
                variant="contained"
                disabled={running || !input.trim() || (summary.total > 0 && summary.ready === summary.total)}
                onClick={() => void runBatch()}
              >
                {results.length ? "ลองใหม่เฉพาะรายการที่เหลือ" : "เริ่มเตรียมภาพปก"}
              </Button>
              <Button
                disabled={running || !results.length}
                onClick={() => {
                  setResults([]);
                  setInput("");
                  setInputError("");
                }}
              >
                เริ่มชุดใหม่
              </Button>
            </Stack>
            {results.length > 0 && (
              <>
                <Alert severity={summary.ready === summary.total ? "success" : "warning"} role="status">
                  พร้อม {summary.ready}/{summary.total} รายการ • ไม่สำเร็จ {summary.failed} • รอ {summary.pending}
                  {summary.ready !== summary.total && " — ยังไม่พร้อมนำเข้าข่าว"}
                </Alert>
                <TextField
                  label="ผลลัพธ์สำหรับนำเข้าข่าว (JSON)"
                  multiline
                  minRows={4}
                  maxRows={12}
                  value={JSON.stringify(results, null, 2)}
                  slotProps={{ input: { readOnly: true } }}
                  helperText="คัดลอกผลลัพธ์เก็บไว้ก่อนปิดหน้า เฉพาะรายการ ready ที่มี featuredMediaId เท่านั้นที่บันทึกภาพสำเร็จ"
                  fullWidth
                />
              </>
            )}
          </Stack>
        )}
      </Box>
    </Box>
  );
}
