import ExcelJS from 'exceljs';

const PROGRAMMING_LANGUAGES = new Set([
  'java', 'python', 'c', 'c++', 'javascript', 'typescript', 'c#', 'php', 'go',
  'rust', 'kotlin', 'swift', 'r', 'matlab', 'scala', 'perl', 'ruby', 'dart',
  'haskell', 'lua',
]);

const FRAMEWORKS = new Set([
  'react', 'react.js', 'angular', 'vue', 'vue.js', 'next.js', 'nuxt.js', 'svelte',
  'bootstrap', 'tailwind css', 'redux', 'jquery', 'material ui', 'ant design',
  'framer motion', 'three.js', 'react native', 'node.js', 'express', 'express.js',
  'spring boot', 'django', 'flask', 'fastapi', 'laravel', 'ruby on rails',
  'asp.net', 'nest.js', 'koa.js', 'hapi.js', 'strapi', 'flutter', 'ionic',
  'xamarin', 'tensorflow', 'pytorch', 'scikit-learn', 'keras', 'langchain',
  'jest', 'vitest', 'cypress', 'selenium',
]);

const OTHER_TECHNICAL = new Set([
  'html', 'css', 'sass/scss', 'webpack', 'vite', 'rest apis', 'graphql', 'grpc',
  'microservices', 'serverless', 'websockets', 'mysql', 'mongodb', 'postgresql',
  'oracle sql', 'sql server', 'redis', 'firebase', 'sqlite', 'cassandra',
  'dynamodb', 'elasticsearch', 'neo4j', 'couchdb', 'mariadb', 'supabase',
  'machine learning', 'deep learning', 'artificial intelligence',
  'natural language processing', 'nlp', 'computer vision', 'pandas', 'numpy',
  'matplotlib', 'seaborn', 'opencv', 'generative ai', 'large language models',
  'llms', 'hugging face', 'reinforcement learning', 'data science', 'data analysis',
  'aws', 'azure', 'google cloud', 'docker', 'kubernetes', 'ci/cd', 'jenkins',
  'github actions', 'terraform', 'ansible', 'linux', 'shell scripting', 'nginx',
  'apache', 'cloudflare', 'vercel', 'netlify', 'heroku', 'digitalocean',
  'git', 'github', 'gitlab', 'postman', 'vs code', 'intellij idea', 'jira',
  'figma', 'mocha', 'chai', 'rabbitmq', 'apache kafka', 'socket.io',
  'data structures and algorithms', 'dsa', 'object-oriented programming', 'oop',
  'dbms', 'operating systems', 'computer networks', 'system design',
  'design patterns', 'compiler design', 'discrete mathematics',
  'theory of computation', 'software engineering', 'agile', 'scrum',
  'network security', 'ethical hacking', 'penetration testing', 'cryptography',
  'owasp', 'cybersecurity', 'firewalls', 'siem', 'vulnerability assessment',
  'android development', 'ios development',
]);

/**
 * Categorizes a student's real skills list into Programming Languages,
 * Frameworks, Technical Skills, and Other Skills without inventing entries.
 */
export function categorizeStudentSkills(skills = []) {
  const programmingLanguages = [];
  const frameworks = [];
  const technicalSkills = [];
  const otherSkills = [];

  for (const raw of skills) {
    const skill = String(raw || '').trim();
    if (!skill) continue;
    const normalized = skill.toLowerCase();

    if (PROGRAMMING_LANGUAGES.has(normalized)) {
      programmingLanguages.push(skill);
      technicalSkills.push(skill);
    } else if (FRAMEWORKS.has(normalized)) {
      frameworks.push(skill);
      technicalSkills.push(skill);
    } else if (OTHER_TECHNICAL.has(normalized)) {
      technicalSkills.push(skill);
    } else {
      otherSkills.push(skill);
    }
  }

  return { programmingLanguages, frameworks, technicalSkills, otherSkills };
}

function getColumnLetter(colNumber) {
  let num = colNumber;
  let letters = '';
  while (num > 0) {
    const mod = (num - 1) % 26;
    letters = String.fromCharCode(65 + mod) + letters;
    num = Math.floor((num - 1) / 26);
  }
  return letters;
}

function styleWorksheet(worksheet) {
  const headerRow = worksheet.getRow(1);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E40AF' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = {
      bottom: { style: 'thin', color: { argb: 'FF93C5FD' } },
    };
  });

  worksheet.views = [{ state: 'frozen', ySplit: 1 }];

  if (worksheet.columnCount > 0) {
    const lastCol = getColumnLetter(worksheet.columnCount);
    worksheet.autoFilter = {
      from: 'A1',
      to: `${lastCol}1`,
    };
  }

  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    row.alignment = { vertical: 'top', wrapText: true };
  });

  worksheet.columns.forEach((column) => {
    let maxLen = column.header ? String(column.header).length : 12;
    column.eachCell({ includeEmpty: true }, (cell) => {
      const val = cell.value;
      let textLen = 0;
      if (val instanceof Date) {
        textLen = 12;
      } else if (val !== null && val !== undefined) {
        textLen = String(val).length;
      }
      if (textLen > maxLen) maxLen = textLen;
    });
    column.width = Math.min(45, Math.max(14, maxLen + 4));
  });
}

/**
 * Generates a formatted 4-sheet ExcelJS workbook from real GradLink student records.
 */
export async function buildStudentExportWorkbook(students = []) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'GradLink Admin';
  workbook.created = new Date();

  // Deduplicate by studentId to guarantee one row per student in Overview/Skills/Resume
  const seenIds = new Set();
  const uniqueStudents = [];
  for (const s of students) {
    if (!s?.studentId || seenIds.has(s.studentId)) continue;
    seenIds.add(s.studentId);
    uniqueStudents.push(s);
  }

  // ── Sheet 1: Student Overview ────────────────────────────────────────────────
  const overviewSheet = workbook.addWorksheet('Student Overview');
  overviewSheet.columns = [
    { header: 'Student Name', key: 'name' },
    { header: 'Roll Number', key: 'rollNumber' },
    { header: 'Email Address', key: 'email' },
    { header: 'Phone Number', key: 'phone' },
    { header: 'Department / Branch', key: 'department' },
    { header: 'Passout Year', key: 'graduationYear' },
    { header: 'CGPA', key: 'cgpa' },
    { header: 'Percentage (%)', key: 'percentage' },
    { header: 'Active Backlogs', key: 'backlogs' },
    { header: 'Skills', key: 'skills' },
    { header: 'Preferred Roles', key: 'preferredRoles' },
    { header: 'LinkedIn URL', key: 'linkedinUrl' },
    { header: 'GitHub URL', key: 'githubUrl' },
    { header: 'Portfolio URL', key: 'portfolioUrl' },
    { header: 'Resume Available', key: 'resumeAvailable' },
    { header: 'Resume Reference', key: 'resumeReference' },
    { header: 'Total Applications', key: 'applicationCount' },
    { header: 'Companies Applied To', key: 'companiesApplied' },
  ];

  // ── Sheet 2: Student Skills ──────────────────────────────────────────────────
  const skillsSheet = workbook.addWorksheet('Student Skills');
  skillsSheet.columns = [
    { header: 'Student Name', key: 'name' },
    { header: 'Roll Number', key: 'rollNumber' },
    { header: 'Technical Skills', key: 'technicalSkills' },
    { header: 'Programming Languages', key: 'programmingLanguages' },
    { header: 'Frameworks', key: 'frameworks' },
    { header: 'Other Skills', key: 'otherSkills' },
  ];

  // ── Sheet 3: Job Applications ────────────────────────────────────────────────
  const appsSheet = workbook.addWorksheet('Job Applications');
  appsSheet.columns = [
    { header: 'Student Name', key: 'studentName' },
    { header: 'Roll Number', key: 'rollNumber' },
    { header: 'Company Name', key: 'company' },
    { header: 'Job Title', key: 'jobTitle' },
    { header: 'Applied Job ID', key: 'jobId' },
    { header: 'Application Date', key: 'appliedAt', style: { numFmt: 'yyyy-mm-dd' } },
    { header: 'Application Status', key: 'status' },
  ];

  // ── Sheet 4: Resume Details ──────────────────────────────────────────────────
  const resumeSheet = workbook.addWorksheet('Resume Details');
  resumeSheet.columns = [
    { header: 'Student Name', key: 'name' },
    { header: 'Roll Number', key: 'rollNumber' },
    { header: 'Resume Availability', key: 'resumeAvailable' },
    { header: 'Resume File Reference', key: 'resumeReference' },
    { header: 'Resume Upload Date', key: 'resumeUploadedAt', style: { numFmt: 'yyyy-mm-dd' } },
  ];

  for (const s of uniqueStudents) {
    const companies = [...new Set(s.applications.map((a) => a.company).filter(Boolean))];
    const roll = s.rollNumber || 'N/A';

    overviewSheet.addRow({
      name: s.name || '',
      rollNumber: roll,
      email: s.email || '',
      phone: s.phone || 'N/A',
      department: s.department || 'N/A',
      graduationYear: typeof s.graduationYear === 'number' ? s.graduationYear : null,
      cgpa: typeof s.cgpa === 'number' ? s.cgpa : null,
      percentage: typeof s.percentage === 'number' ? s.percentage : null,
      backlogs: typeof s.backlogs === 'number' ? s.backlogs : null,
      skills: s.skills?.length ? s.skills.join(', ') : 'N/A',
      preferredRoles: s.preferredRoles?.length ? s.preferredRoles.join(', ') : 'N/A',
      linkedinUrl: s.linkedinUrl || 'N/A',
      githubUrl: s.githubUrl || 'N/A',
      portfolioUrl: s.portfolioUrl || 'N/A',
      resumeAvailable: s.hasResume ? 'Yes' : 'No',
      resumeReference: s.hasResume ? (s.resumeFilename || s.resumeDownloadPath) : 'N/A',
      applicationCount: s.applications.length,
      companiesApplied: companies.length ? companies.join(', ') : 'None',
    });

    skillsSheet.addRow({
      name: s.name || '',
      rollNumber: roll,
      technicalSkills: s.categorizedSkills?.technicalSkills?.length
        ? s.categorizedSkills.technicalSkills.join(', ')
        : 'N/A',
      programmingLanguages: s.categorizedSkills?.programmingLanguages?.length
        ? s.categorizedSkills.programmingLanguages.join(', ')
        : 'N/A',
      frameworks: s.categorizedSkills?.frameworks?.length
        ? s.categorizedSkills.frameworks.join(', ')
        : 'N/A',
      otherSkills: s.categorizedSkills?.otherSkills?.length
        ? s.categorizedSkills.otherSkills.join(', ')
        : 'N/A',
    });

    for (const app of s.applications) {
      appsSheet.addRow({
        studentName: s.name || '',
        rollNumber: roll,
        company: app.company || 'N/A',
        jobTitle: app.jobTitle || 'N/A',
        jobId: app.jobId || 'N/A',
        appliedAt: app.appliedAt ? new Date(app.appliedAt) : null,
        status: app.status || 'submitted',
      });
    }

    const resumeRef = s.hasResume
      ? (s.resumeFilename ? `${s.resumeFilename} (${s.resumeDownloadPath})` : s.resumeDownloadPath)
      : 'N/A';

    resumeSheet.addRow({
      name: s.name || '',
      rollNumber: roll,
      resumeAvailable: s.hasResume ? 'Available' : 'Not Uploaded',
      resumeReference: resumeRef,
      resumeUploadedAt: s.resumeUploadedAt ? new Date(s.resumeUploadedAt) : null,
    });
  }

  [overviewSheet, skillsSheet, appsSheet, resumeSheet].forEach(styleWorksheet);

  return workbook;
}
