const generatedAt = "2026-08-04T06:00:00.000Z";
const siteSettings = {
  siteName: "วิทยาลัยเกษตรและเทคโนโลยีร้อยเอ็ด",
  eyebrow: "RCAT",
  intro: "สถานศึกษาอาชีวศึกษาเกษตรเพื่อผู้เรียนและชุมชน",
  campus: "ร้อยเอ็ด",
  phone: "043-000-000",
  fax: "",
  email: "contact@rcat.ac.th",
  address: "จังหวัดร้อยเอ็ด ประเทศไทย",
  admissionUrl: "",
  facebookUrl: "",
  youtubeUrl: "",
  tiktokUrl: "",
  heroTitle: "RCAT",
  heroDescription: "เว็บไซต์สถานศึกษา",
  heroChip: "RCAT",
  heroImageUrl: "",
  directorName: "",
  directorTitle: "",
  directorDescription: "",
  directorImageUrl: "",
  mapUrl: "",
  mapEmbedUrl: "",
  footerTitle: "RCAT",
  footerDescription: "",
  footerDirectoryGroups: [],
  messengerUrl: "",
  messengerLabel: "",
  messengerEnabled: false,
  mourningModeEnabled: false,
  mourningModeLabel: "",
  mourningModeNotice: ""
};

const homepageSettings = {
  carousel: {
    autoplayEnabled: false,
    autoplayIntervalSeconds: 5,
    showArrows: true,
    showDots: true,
    pauseOnHover: true,
    pauseOnFocus: true,
    transition: "slide"
  },
  introGate: {
    enabled: false,
    imageUrl: "",
    imageAlt: "",
    primaryButtonLabel: "เข้าสู่เว็บไซต์",
    secondaryButtonLabel: "",
    secondaryButtonUrl: "",
    storageKey: "rcat.intro.dismissed"
  },
  marquee: { enabled: false, label: "", text: "", speedSeconds: 20 },
  introVideo: { enabled: false, title: "", youtubeEmbedUrl: "" }
};

const publishedSummary = {
  id: "content-published",
  title: "ข่าว SSR Production",
  slug: "published-news",
  type: "news",
  status: "published",
  owner: "งานประชาสัมพันธ์",
  summary: "ข่าวสำหรับตรวจ production SSR cutover",
  publishAt: "2026-08-04T05:00:00.000Z"
};

const publishedItem = {
  ...publishedSummary,
  updatedAt: "2026-08-04T05:30:00.000Z",
  body: "เนื้อหาที่ crawler ต้องเห็นโดยไม่ใช้ JavaScript"
};

function createShellPayload() {
  return {
    siteSettings,
    homepageSettings,
    displaySettings: { dateFormat: "D MMMM BBBB", timeMode: "24h" },
    menu: [],
    generatedAt
  };
}

function createHomePayload() {
  return {
    carouselSlides: [],
    externalServices: [],
    visitorStats: {
      enabled: false,
      usersToday: 0,
      usersYesterday: 0,
      usersThisMonth: 0,
      usersThisYear: 0,
      totalUsers: 0,
      totalViews: 0,
      onlineUsers: 0,
      updatedAt: generatedAt
    },
    latestNews: [publishedSummary],
    latestAnnouncements: [],
    procurementItems: [],
    jobOpportunityItems: [],
    achievementItems: [],
    programItems: [],
    documentItems: [],
    eventItems: [],
    media: [],
    generatedAt
  };
}

// Shared fixture data for Node SSR tests and the workerd-local service binding.
// Public workload fixture only: all names, slugs, media and assignments are synthetic.
// Counts mirror the aggregate large-division shape, never a real personnel record.
export function createLargeOrganizationFixture() {
  const units = Array.from({ length: 59 }, (_, i) => ({
    contentId: "fixture-unit-" + i,
    parentContentId: i === 0 ? null : "fixture-unit-" + Math.floor((i - 1) / 3),
    unitKind: i === 0 ? "division" : "work",
    sortOrder: i,
    slug: i === 0 ? "fixture-large-division" : "fixture-org-" + i,
    title: "หน่วยงานสังเคราะห์ " + i,
    summary: "รายละเอียดหน่วยงานสังเคราะห์",
    depth: i === 0 ? 0 : Math.floor(Math.log(i + 1) / Math.log(3)) + 1,
    chartMode: "rows"
  }));
  const media = Array.from({ length: 111 }, (_, i) => ({
    id: "org-photo-" + i,
    fileId: "org-photo-" + i,
    name: "ภาพสังเคราะห์ " + i,
    type: "image",
    size: "10 KB",
    owner: "fixture",
    driveUrl: "https://drive.google.com/file/d/synthetic-" + i + "/view",
    previewUrl: "https://drive.google.com/thumbnail?id=synthetic-" + i + "&sz=w640",
    embedUrl: "",
    updatedAt: generatedAt,
    altText: "ภาพสังเคราะห์"
  }));
  const positions = Array.from({ length: 223 }, (_, i) => ({
    id: "fixture-position-" + i,
    unitContentId: units[i % units.length].contentId,
    title: "ตำแหน่งสังเคราะห์ " + i,
    groupLabel: "กลุ่มงาน",
    groupSortOrder: 0,
    sortOrder: i,
    displayStyle: "default",
    assignments: Array.from({ length: i < 64 ? 3 : 2 }, (_, j) => ({
      id: "fixture-assignment-" + i + "-" + j,
      dutyDetail: "ภารกิจสังเคราะห์",
      sortOrder: j,
      person: {
        id: "fixture-person-" + ((i * 3 + j) % 118),
        displayName: "บุคลากรสังเคราะห์ " + i + "-" + j,
        personnelType: "ครู",
        employmentPosition: "ตำแหน่งทางราชการสังเคราะห์",
        educationQualifications: "",
        photoMediaId: media[(i * 3 + j) % media.length].id,
        publicEmail: "",
        publicPhone: ""
      }
    }))
  }));
  return { unit: units[0], ancestors: [], units, positions, media };
}

export function publicSsrFixtureResponse(url: URL): Response {
  if (url.pathname === "/api/public/shell") {
    return Response.json(createShellPayload());
  }

  if (url.pathname === "/api/public/home") {
    return Response.json(createHomePayload());
  }

  if (url.pathname === "/api/public/content/published-news") {
    return Response.json({ item: publishedItem, media: [], relatedItems: [], generatedAt });
  }

  if (url.pathname === "/api/public/organization/fixture-large-division") {
    return Response.json(createLargeOrganizationFixture());
  }

  if (url.pathname === "/api/public/organization/rcat-2569-business") {
    const unit = {
      contentId: "org-business",
      parentContentId: null,
      unitKind: "department",
      sortOrder: 0,
      slug: "rcat-2569-business",
      title: "แผนกวิชาบริหารธุรกิจ",
      summary: "ผังองค์กรแผนกวิชา",
      depth: 0
    };
    return Response.json({ unit, ancestors: [], units: [unit], positions: [], media: [] });
  }

  if (url.pathname === "/api/public/search") {
    return Response.json({
      query: url.searchParams.get("q") || "",
      items: [],
      menu: [],
      siteSettings,
      homepageSettings,
      displaySettings: { dateFormat: "D MMMM BBBB", timeMode: "24h" },
      pagination: { page: 1, pageSize: 12, totalItems: 0, totalPages: 0 },
      generatedAt
    });
  }

  return Response.json({ error: `Unexpected request: ${url.pathname}${url.search}` }, { status: 404 });
}
