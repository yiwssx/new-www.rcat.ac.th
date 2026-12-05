# Production Smoke Test Report Template

Updated: 2026-12-05 (template contract reconciliation; no field results asserted).

ใช้เอกสารนี้บันทึกผลตรวจจริงหลัง Deploy โดยอ้างอิงจาก [Production Smoke Checklist](./production-smoke-checklist.md)

สถานะโครงการปัจจุบันให้อ้างอิง `docs/architecture/current-project-state.md` โดย M20/M21 เป็นประวัติการย้ายระบบและ stabilization ไม่ใช่เฟสที่ active ปัจจุบัน Reliability Roadmap v2 เสร็จครบแล้ว: Phase 0, Phase A, Phase B (B1/B2/B3) และ Phase C เป็น complete เอกสารนี้บันทึกผล smoke test และไม่ใช่การอนุมัติให้แก้ไข production นอกขอบเขต

สัญญา runtime ที่ปรับให้ตรงกันล่าสุดเมื่อ 2026-09-16 บันทึกไว้ใน [https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/architecture/current-contract-reconciliation-2026-09-16.md](https://github.com/yiwssx/new-www.rcat.ac.th/blob/40a48e1f92d3b975b55d594f6b77c92fcd77e60d/docs/architecture/current-contract-reconciliation-2026-09-16.md)

## 1. Deployment Information

| รายการ                       | รายละเอียด  |
| ---------------------------- | ---------- |
| Deployment URL               |            |
| Vercel Deployment ID หรือ URL |            |
| Commit SHA                   |            |
| วันที่/เวลาที่ทดสอบ               |            |
| ผู้ทดสอบ                       |            |
| Browser/Device               |            |
| Environment                  | Production |
| หมายเหตุรอบ Deploy            |            |

## 2. Environment Variables / Runtime Settings Checked

| Environment variable / setting             | ตรวจแล้ว | ค่า/แหล่งอ้างอิง | หมายเหตุ                                      |
| ------------------------------------------ | ------- | ------------ | -------------------------------------------- |
| Cloudflare Public API origin               | [ ]     |              | Record only source label, not private values |
| Cloudflare Admin proxy/server settings     | [ ]     |              | Record only source label, not secrets        |
| Apps Script media bridge server settings   | [ ]     |              | Record only status, not bridge URL/token     |
| Complaint proxy server setting if in scope | [ ]     |              | Record only configured/not configured        |
| Public site URL                            | [ ]     |              |                                              |
| Analytics strategy                         | [ ]     |              |                                              |
| GTM ID                                     | [ ]     |              |                                              |
| GA4 Measurement ID                         | [ ]     |              |                                              |
| Vercel Analytics / Speed Insights setting  | [ ]     |              |                                              |
| อื่น ๆ                                       | [ ]     |              |                                              |

Public structured data has no `VITE_PUBLIC_API_PROVIDER` selector. Browser code uses `VITE_CLOUDFLARE_PUBLIC_API_URL`; server-side Public reads prefer `CLOUDFLARE_PUBLIC_API_URL`.

## 3. Quality Command Results

| Command                 | Result                | Evidence / notes |
| ----------------------- | --------------------- | ---------------- |
| `pnpm format:check`     | Not run / Pass / Fail |                  |
| `pnpm lint:strict`      | Not run / Pass / Fail |                  |
| `pnpm test:unit`        | Not run / Pass / Fail |                  |
| `pnpm test:integration` | Not run / Pass / Fail |                  |
| `pnpm build`            | Not run / Pass / Fail |                  |
| `pnpm quality`          | Not run / Pass / Fail |                  |

- [ ] ถ้า `pnpm quality` fail ได้แยก sub-command ที่ fail แล้วแก้ไขก่อนดำเนินการต่อ
- [ ] ไม่มี test หรือ quality failure ค้างอยู่ก่อนตัดสินใจ release

## 4. Public Homepage / Public Routes Result

**Overall result:** Not tested / Pass / Fail / Pass with known issues

- [ ] หน้าแรกโหลดสำเร็จ
- [ ] `/documents` โหลดสำเร็จบน desktop/mobile
- [ ] `/search?q=...` โหลดสำเร็จและแสดงผลจาก Worker/D1-backed search contract
- [ ] ไม่มี console error จากโค้ดของแอปเรา
- [ ] Route หน้าแรกใช้งานได้หลัง hard refresh
- [ ] First load performance ยังยอมรับได้
- [ ] Marquee speed readable on desktop/tablet/mobile
- [ ] Reduced-motion marquee still moves slowly

**Evidence / notes:**

-

## 5. Intro Gate Result

**Overall result:** Not tested / Pass / Fail / Pass with known issues

- [ ] Intro gate แสดงเมื่อเปิดใช้งานจาก settings
- [ ] Intro gate กดปิดหรือเข้าสู่เว็บไซต์ได้
- [ ] Intro gate ไม่ต้อง refresh หน้าเพื่อแสดงหลัง settings โหลดเสร็จ
- [ ] Intro gate ไม่แสดงเมื่อปิดใช้งาน

**Evidence / notes:**

-

## 6. Carousel Result

**Overall result:** Not tested / Pass / Fail / Pass with known issues

- [ ] Carousel แสดง image-only slides
- [ ] ไม่มี title/subtitle/CTA overlay บังรูป
- [ ] Controls ทำงานเมื่อมีหลาย slide
- [ ] Autoplay ทำงานเมื่อเปิดใช้งาน
- [ ] Autoplay ไม่ทำงานเมื่อปิดใช้งาน
- [ ] รูปแรกถูก prioritize ถูกต้องเมื่อมองเห็นทันที

**Evidence / notes:**

-

## 7. Public Content Detail Result

**Overall result:** Not tested / Pass / Fail / Pass with known issues

- [ ] News detail page โหลดสำเร็จ
- [ ] Announcement detail page โหลดสำเร็จ
- [ ] Dynamic `/content/:slug` response ใช้ `Cache-Control: no-store`
- [ ] Dynamic `/content/:slug` ไม่มี shared Vercel CDN cache directive
- [ ] Metadata แสดง content type, publication status, วันที่ไทยแบบเต็ม, publisher, tags และ view count
- [ ] Sidebar เก่า `รายละเอียดเนื้อหา` ไม่แสดง
- [ ] Attached media แสดงผลได้
- [ ] Related content แสดงผลได้
- [ ] Back button ทำงาน
- [ ] Tags กดได้และ route ไปหน้ารายการที่ filter แล้ว

**Test URLs:**

| ประเภท              | URL | Result                   | Notes |
| ------------------- | --- | ------------------------ | ----- |
| News detail         |     | Not tested / Pass / Fail |       |
| Announcement detail |     | Not tested / Pass / Fail |       |

## 8. Facebook Embed/Fallback Result

**Overall result:** Not tested / Pass / Fail / Pass with known issues

- [ ] Supported regular Facebook Post permalink renders the responsive `facebook.com/plugins/post.php` iframe on desktop/mobile
- [ ] Regular Post source link opens the original permalink
- [ ] Direct `/reel/{id}` renders through Meta SDK/XFBML `.fb-video`, not `plugins/post.php`
- [ ] Reel source link is visible and opens the safe Facebook source URL
- [ ] A Reel may inject one `facebook-jssdk` script and `#fb-root`; duplicate SDK scripts are not created
- [ ] Regular Post does not render `.fb-video` and is not promoted to Reel
- [ ] Confirmed legacy Reel stored as `/{page}/posts/{id}` uses the Reel player contract while its source CTA preserves the stored permalink
- [ ] `/share/p`, `/share/v`, `/share/r`, and `/watch` URLs render fallback instead of a direct embed
- [ ] Fallback link opens the validated original Facebook URL
- [ ] Supported mobile Post/Reel is not replaced by a local thumbnail-only preview
- [ ] Production CSP permits required Meta SDK/connect/frame origins, including `connect.facebook.net`, `www.facebook.com`, and `m.facebook.com`

**Test URLs / evidence:**

| กรณี                          | Public page URL | Facebook URL | Result                   | Notes |
| ---------------------------- | --------------- | ------------ | ------------------------ | ----- |
| Supported regular Post       |                 |              | Not tested / Pass / Fail |       |
| Supported direct Reel        |                 |              | Not tested / Pass / Fail |       |
| Confirmed legacy Reel import |                 |              | Not tested / Pass / Fail |       |
| Unsupported `/share/p`       |                 |              | Not tested / Pass / Fail |       |
| Unsupported `/watch`         |                 |              | Not tested / Pass / Fail |       |

## 9. Analytics / GTM / GA4 / Runtime Incident Result

**Overall result:** Not tested / Pass / Fail / Pass with known issues

- [ ] ก่อนยินยอมและหลังปฏิเสธ/ถอนความยินยอม ไม่มี optional analytics หรือ visitor tracking POST
- [ ] หลังยินยอม Public pages โหลด analytics ตาม configured strategy
- [ ] GTM โหลดเมื่อเปิด GTM strategy
- [ ] GA4 direct `gtag` โหลดเฉพาะเมื่อ strategy เป็น `gtag`; ค่าเดิม `both` เป็น alias ของ GTM ไม่ใช่การส่งสองช่องทาง
- [ ] Login/admin/activate-account/reset-password routes ไม่ส่ง public analytics `page_view`
- [ ] ตรวจ public `page_view` ใน GTM/GA4 debug tools แล้ว ถ้ามีสิทธิ์เข้าถึง
- [ ] Vercel Analytics และ Speed Insights โหลดเฉพาะจุดที่คาดไว้
- [ ] Visitor stats / Who's Online อ่านจาก Cloudflare analytics path
- [ ] ถ้าทดสอบ B2 incident feed ให้ยืนยันว่าไม่เก็บ message/stack/body/query/token/PII นอก allowlist

**Evidence / notes:**

-

## 10. Admin CMS / System Health Result

Authenticated or mutable checks require a separately authorized scope. Automatic production verification is read-only; the deliberate disposable CMS field operation is separate. Mark unapproved checks Not tested, never execute them just to complete this template.

**Overall result:** Not tested / Pass / Fail / Pass with known issues

- [ ] Fresh unauthenticated `/login` may receive `/api/cms-auth/session` `401` but makes zero Admin capability requests
- [ ] Fresh unauthenticated `/admin` redirects to Login without an anonymous `/api/admin/capabilities` request
- [ ] Successful Login confirms Session first, then loads capabilities before authenticated Admin state is shown
- [ ] Admin login works
- [ ] `/admin/system-health` works for an authorized `dashboard.read` user
- [ ] B1 live health checks refresh explicitly
- [ ] B2 Runtime Incident Feed loads bounded authenticated aggregates
- [ ] B3 Health Aggregation shows Phase A/P6A/P6B/P6C/deployment/B2 summary without browser infrastructure credentials
- [ ] Content list loads
- [ ] Create content works
- [ ] Edit content works
- [ ] Publish/unpublish status works
- [ ] Documents admin loads and respects draft/published behavior
- [ ] Media selection works
- [ ] Media upload/delete shows blocking loading and acknowledged success/error result
- [ ] Content save/publish/delete shows blocking loading and acknowledged success/error result
- [ ] Documents, Menu, Users, Calendar, Carousel, E-Service, and Settings use acknowledged result modals for writes
- [ ] Carousel slide management works
- [ ] Intro gate settings can be saved
- [ ] Facebook post content block accepts a valid permalink URL
- [ ] Facebook Reel content block accepts direct `/reel/{id}` and renders through the SDK player path
- [ ] Unsupported Facebook URLs display fallback on the public page
- [ ] No unexpected Apps Script media bridge errors
- [ ] No browser-side direct Apps Script structured read/write observed

**Evidence / notes:**

-

## 11. Vercel Logs / Performance Result

**Overall result:** Not tested / Pass / Fail / Pass with known issues

- [ ] Vercel deployment succeeded when Vercel-owned runtime changed
- [ ] Homepage route works
- [ ] `/documents` and Search routes work
- [ ] Public content detail routes work
- [ ] Admin route works
- [ ] Browser hard refresh works
- [ ] No critical runtime errors in Vercel logs
- [ ] Speed Insights does not show obvious regression
- [ ] First load performance remains acceptable

**Exact-deployment note:** Phase A classifies the commit diff with the same Vercel runtime rules before evaluating GitHub's `Vercel` status. `Canceled by Ignored Build Step`/`Ignored Build Step` is accepted only for a non-runtime-only diff, in which case no new production deployment exists and browser smoke is not required. An ignored runtime-impacting change still fails closed. A normal deployment must report `success` with a non-empty `target_url` before browser smoke starts. Record the actual Vercel deployment ID/URL above whenever the release process requires deployment-record evidence in addition to the commit-linked gate.

**Evidence / notes:**

-

## 12. Rollback Readiness Result

**Overall result:** Not tested / Ready / Not ready / Ready with notes

- [ ] Last known good deployment identified
- [ ] Rollback path in Vercel confirmed
- [ ] Environment variable changes noted before deployment
- [ ] Dependency upgrades were not combined with unrelated feature releases

| รายการ                       | รายละเอียด |
| ---------------------------- | --------- |
| Last known good deployment   |           |
| Rollback method              |           |
| Environment variable changes |           |
| Dependency upgrade notes     |           |

## 13. Failed Checks

| Section | Failed check | Impact | Owner | Action | Priority          | Target fix date | Status                                     |
| ------- | ------------ | ------ | ----- | ------ | ----------------- | --------------- | ------------------------------------------ |
|         |              |        |       |        | P0 / P1 / P2 / P3 |                 | Open / In progress / Fixed / Accepted risk |

## 14. Final Release Decision

เลือกผลลัพธ์สุดท้ายเพียงข้อเดียว

- [ ] Pass
- [ ] Pass with known issues
- [ ] Block release

**Decision rationale:**

- **Release approver:**

-
