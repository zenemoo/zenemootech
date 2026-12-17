-- ZENEMOO Production Database Schema
-- Run this script in the Supabase SQL Editor to wipe existing tables and initialize the new architecture.

-- Step 1: Remove old tables
DROP TABLE IF EXISTS team CASCADE;
DROP TABLE IF EXISTS contacts CASCADE;
DROP TABLE IF EXISTS subscribers CASCADE;
DROP TABLE IF EXISTS media CASCADE;

-- Step 2: Create Table 1: team
CREATE TABLE team (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  position INTEGER UNIQUE NOT NULL,
  name TEXT NOT NULL,
  designation TEXT,
  department TEXT,
  badge TEXT DEFAULT 'Specialist',
  skills TEXT[] DEFAULT '{}',
  bio TEXT,
  image_url TEXT,
  public_id TEXT,
  linkedin TEXT,
  github TEXT,
  twitter TEXT,
  email TEXT,
  phone TEXT,
  status TEXT DEFAULT 'active',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Table 2: contacts
CREATE TABLE contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  company TEXT,
  service TEXT,
  language TEXT DEFAULT 'Hindi',
  inquiry_code TEXT,
  notes TEXT,
  message TEXT NOT NULL,
  status TEXT DEFAULT 'unread',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Migration commands for existing Supabase database:
-- Run these in Supabase SQL Editor if you want all extended metrics and staff profile columns:
-- ALTER TABLE team ADD COLUMN IF NOT EXISTS slug TEXT;
-- ALTER TABLE team ADD COLUMN IF NOT EXISTS employee_id TEXT;
-- ALTER TABLE team ADD COLUMN IF NOT EXISTS joining_date TEXT;
-- ALTER TABLE team ADD COLUMN IF NOT EXISTS experience TEXT;
-- ALTER TABLE team ADD COLUMN IF NOT EXISTS location TEXT;
-- ALTER TABLE team ADD COLUMN IF NOT EXISTS languages TEXT[] DEFAULT '{}';
-- ALTER TABLE team ADD COLUMN IF NOT EXISTS availability TEXT;
-- ALTER TABLE team ADD COLUMN IF NOT EXISTS portfolio TEXT;
-- ALTER TABLE team ADD COLUMN IF NOT EXISTS long_bio TEXT;
-- ALTER TABLE team ADD COLUMN IF NOT EXISTS ai_summary TEXT;
-- ALTER TABLE team ADD COLUMN IF NOT EXISTS projects_completed TEXT;
-- ALTER TABLE team ADD COLUMN IF NOT EXISTS accuracy TEXT;
-- ALTER TABLE team ADD COLUMN IF NOT EXISTS datasets_processed TEXT;
-- ALTER TABLE team ADD COLUMN IF NOT EXISTS hours_worked TEXT;
-- ALTER TABLE team ADD COLUMN IF NOT EXISTS completion_rate TEXT;
-- ALTER TABLE team ADD COLUMN IF NOT EXISTS quality_score TEXT;
-- ALTER TABLE team ADD COLUMN IF NOT EXISTS timeline JSONB DEFAULT '[]';
-- ALTER TABLE team ADD COLUMN IF NOT EXISTS achievements JSONB DEFAULT '[]';

-- ALTER TABLE contacts ADD COLUMN IF NOT EXISTS language TEXT DEFAULT 'Hindi';
-- ALTER TABLE contacts ADD COLUMN IF NOT EXISTS inquiry_code TEXT;
-- ALTER TABLE contacts ADD COLUMN IF NOT EXISTS notes TEXT;

-- Table 3: subscribers
CREATE TABLE subscribers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  status TEXT DEFAULT 'active',
  subscribed_at TIMESTAMPTZ DEFAULT NOW()
);

-- Table 4: media
CREATE TABLE media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT DEFAULT 'general',
  entity_id TEXT,
  asset_type TEXT DEFAULT 'image',
  original_filename TEXT,
  seo_filename TEXT,
  alt_text TEXT,
  title TEXT,
  description TEXT,
  caption TEXT,
  folder TEXT DEFAULT 'zenemoo/team',
  cloudinary_public_id TEXT,
  cloudinary_secure_url TEXT,
  public_id TEXT,
  image_url TEXT NOT NULL,
  asset_id TEXT,
  width INTEGER,
  height INTEGER,
  format TEXT,
  bytes INTEGER,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  updated_by TEXT
);

-- Image SEO Media Migration Commands for existing Supabase instance:
-- ALTER TABLE media ADD COLUMN IF NOT EXISTS entity_type TEXT DEFAULT 'general';
-- ALTER TABLE media ADD COLUMN IF NOT EXISTS entity_id TEXT;
-- ALTER TABLE media ADD COLUMN IF NOT EXISTS asset_type TEXT DEFAULT 'image';
-- ALTER TABLE media ADD COLUMN IF NOT EXISTS original_filename TEXT;
-- ALTER TABLE media ADD COLUMN IF NOT EXISTS seo_filename TEXT;
-- ALTER TABLE media ADD COLUMN IF NOT EXISTS alt_text TEXT;
-- ALTER TABLE media ADD COLUMN IF NOT EXISTS title TEXT;
-- ALTER TABLE media ADD COLUMN IF NOT EXISTS description TEXT;
-- ALTER TABLE media ADD COLUMN IF NOT EXISTS caption TEXT;
-- ALTER TABLE media ADD COLUMN IF NOT EXISTS cloudinary_public_id TEXT;
-- ALTER TABLE media ADD COLUMN IF NOT EXISTS cloudinary_secure_url TEXT;
-- ALTER TABLE media ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
-- ALTER TABLE media ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
-- ALTER TABLE media ADD COLUMN IF NOT EXISTS updated_by TEXT;

-- Table 4B: site_branding
CREATE TABLE IF NOT EXISTS site_branding (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_type TEXT DEFAULT 'site_logo',
  asset_name TEXT DEFAULT 'Zenemoo Official Site Logo',
  cloudinary_public_id TEXT,
  cloudinary_secure_url TEXT NOT NULL,
  resource_type TEXT DEFAULT 'image',
  format TEXT DEFAULT 'png',
  width INTEGER DEFAULT 0,
  height INTEGER DEFAULT 0,
  version TEXT,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  updated_by TEXT DEFAULT 'admin'
);


-- Table 5: partners
CREATE TABLE partners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  position INTEGER DEFAULT 1,
  name TEXT NOT NULL,
  role TEXT,
  badge TEXT DEFAULT 'AI Partner',
  image_url TEXT,
  public_id TEXT,
  website_url TEXT,
  status TEXT DEFAULT 'active',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Table 6: opportunities
CREATE TABLE opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  position INTEGER DEFAULT 1,
  title TEXT NOT NULL,
  partner_name TEXT NOT NULL,
  badge TEXT DEFAULT 'ACTIVE',
  status TEXT DEFAULT 'active', -- active, stopped, coming_soon
  description TEXT,
  company_logo TEXT,
  poster_url TEXT,
  public_id TEXT,
  features TEXT[],
  requirements TEXT[],
  language_skills TEXT[],
  eligibility_criteria TEXT[],
  linkedin_post_url TEXT,
  pdf_link TEXT,
  contact_details JSONB DEFAULT '{}', -- { email, phone, contact_person }
  custom_questions JSONB DEFAULT '[]', -- array of admin questions { id, label, type, required }
  action_url TEXT DEFAULT '#desicrew-contributors',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Table 7: opportunity_applications
CREATE TABLE opportunity_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_id TEXT UNIQUE,
  opportunity_id TEXT NOT NULL,
  opportunity_title TEXT NOT NULL,
  applicant_name TEXT NOT NULL,
  applicant_email TEXT NOT NULL,
  applicant_phone TEXT NOT NULL,
  answers JSONB DEFAULT '{}',
  status TEXT DEFAULT 'pending', -- pending, shortlisted, accepted, rejected
  admin_notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Table 8: talent_registrations (Zenemoo AI Data Talent & Partner Registration System)
CREATE TABLE IF NOT EXISTS talent_registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_code TEXT UNIQUE,
  full_name TEXT NOT NULL,
  gender TEXT DEFAULT 'Male',
  date_of_birth DATE DEFAULT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  country_code TEXT DEFAULT '+91',
  state TEXT NOT NULL,
  city_district TEXT NOT NULL,
  preferred_contact TEXT NOT NULL DEFAULT 'WhatsApp',
  
  -- Role & Contribution
  primary_role TEXT NOT NULL,
  role_details JSONB DEFAULT '{}',
  
  -- Experience & Capability
  has_previous_experience BOOLEAN DEFAULT false,
  work_capabilities TEXT[] DEFAULT '{}',
  availability TEXT NOT NULL DEFAULT 'Immediately',
  working_preference TEXT NOT NULL DEFAULT 'Project Basis',
  
  -- Equipment & Resources
  equipment_resources JSONB DEFAULT '{}',
  
  -- Additional Info & Consents
  additional_info JSONB DEFAULT '{}',
  consents JSONB DEFAULT '{}',
  
  -- Internal Admin Fields (Protected - Never exposed publicly)
  status TEXT DEFAULT 'pending', -- pending, verified, shortlisted, rejected, archived
  internal_notes TEXT DEFAULT '',
  internal_scoring INTEGER DEFAULT 0,
  is_archived BOOLEAN DEFAULT false,
  
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_talent_reg_state ON talent_registrations(state);
CREATE INDEX IF NOT EXISTS idx_talent_reg_role ON talent_registrations(primary_role);
CREATE INDEX IF NOT EXISTS idx_talent_reg_status ON talent_registrations(status);
CREATE INDEX IF NOT EXISTS idx_talent_reg_availability ON talent_registrations(availability);

-- Table 9: talent_languages
CREATE TABLE IF NOT EXISTS talent_languages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id UUID REFERENCES talent_registrations(id) ON DELETE CASCADE,
  language TEXT NOT NULL,
  proficiency TEXT NOT NULL, -- Native, Fluent, Advanced, Intermediate
  speaker_availability TEXT NOT NULL, -- I am a native speaker, I can arrange native speakers, Both
  capacity INTEGER DEFAULT 1, -- Speaker count capacity if arrangeable
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_talent_lang_lang ON talent_languages(language);
CREATE INDEX IF NOT EXISTS idx_talent_lang_reg ON talent_languages(registration_id);

-- Table 10: talent_experiences
CREATE TABLE IF NOT EXISTS talent_experiences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id UUID REFERENCES talent_registrations(id) ON DELETE CASCADE,
  project_company_name TEXT,
  type_of_work TEXT,
  languages_used TEXT,
  work_volume TEXT,
  duration TEXT,
  description TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Table 11: talent_admin_notes
CREATE TABLE IF NOT EXISTS talent_admin_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id UUID REFERENCES talent_registrations(id) ON DELETE CASCADE,
-- Table 12: talent_supported_languages (Admin Supported Languages Directory)
CREATE TABLE IF NOT EXISTS talent_supported_languages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  language TEXT UNIQUE NOT NULL,
  code TEXT,
  status TEXT DEFAULT 'active', -- active, inactive
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_supported_lang_name ON talent_supported_languages(language);
CREATE INDEX IF NOT EXISTS idx_supported_lang_status ON talent_supported_languages(status);

-- Initial seed for supported languages
INSERT INTO talent_supported_languages (language, code, status) VALUES
  ('Adi', 'ADI', 'active'),
  ('Aka (Hrusso)', 'AKA', 'active'),
  ('Anal', 'ANA', 'active'),
  ('Angami', 'ANG', 'active'),
  ('Angika', 'ANG', 'active'),
  ('Ao', 'AO', 'active'),
  ('Apatani', 'APA', 'active'),
  ('Arabic', 'ARA', 'active'),
  ('Assamese', 'AS', 'active'),
  ('Awadhi', 'AWA', 'active'),
  ('Badaga', 'BAD', 'active'),
  ('Baghelkhandi / Bagheli', 'BAG', 'active'),
  ('Bagri', 'BAG', 'active'),
  ('Balti', 'BAL', 'active'),
  ('Banjari / Lambadi', 'BAN', 'active'),
  ('Beary', 'BEA', 'active'),
  ('Bengali', 'BN', 'active'),
  ('Bhili / Bhilodi', 'BHI', 'active'),
  ('Bhojpuri', 'BHO', 'active'),
  ('Bhumij', 'BHU', 'active'),
  ('Bhutia', 'BHU', 'active'),
  ('Bishnupriya Manipuri', 'BIS', 'active'),
  ('Bodo', 'brx', 'active'),
  ('Bundelkhandi / Bundeli', 'BUN', 'active'),
  ('Chakhesang / Chokri', 'CHA', 'active'),
  ('Chakma', 'CHA', 'active'),
  ('Chang', 'CHA', 'active'),
  ('Chhattisgarhi', 'CHH', 'active'),
  ('Coorgi / Kodava', 'COO', 'active'),
  ('Dangi', 'DAN', 'active'),
  ('Deori', 'DEO', 'active'),
  ('Dhundhari', 'DHU', 'active'),
  ('Dimasa', 'DIM', 'active'),
  ('Dogri', 'doi', 'active'),
  ('English', 'EN', 'active'),
  ('Gadaba', 'GAD', 'active'),
  ('Gangte', 'GAN', 'active'),
  ('Garhwali', 'GAR', 'active'),
  ('Garo', 'GAR', 'active'),
  ('Gondi', 'GON', 'active'),
  ('Gujarati', 'GU', 'active'),
  ('Hajong', 'HAJ', 'active'),
  ('Halbi', 'HAL', 'active'),
  ('Harauti', 'HAR', 'active'),
  ('Haryanvi', 'HAR', 'active'),
  ('Hindi', 'HI', 'active'),
  ('Hmar', 'HMA', 'active'),
  ('Ho', 'HO', 'active'),
  ('Jaintia / Pnar', 'JAI', 'active'),
  ('Jaunsari', 'JAU', 'active'),
  ('Juang', 'JUA', 'active'),
  ('Kabui / Rongmei', 'KAB', 'active'),
  ('Kangri', 'KAN', 'active'),
  ('Kannada', 'KN', 'active'),
  ('Karbi', 'KAR', 'active'),
  ('Kashmiri', 'KS', 'active'),
  ('Khandeshi', 'KHA', 'active'),
  ('Kharia', 'KHA', 'active'),
  ('Khasi', 'KHA', 'active'),
  ('Khortha', 'KHO', 'active'),
  ('Kinnauri', 'KIN', 'active'),
  ('Kokborok (Tripuri)', 'KOK', 'active'),
  ('Kolami', 'KOL', 'active'),
  ('Kom', 'KOM', 'active'),
  ('Konkani', 'kok', 'active'),
  ('Konyak', 'KON', 'active'),
  ('Korku', 'KOR', 'active'),
  ('Koya', 'KOY', 'active'),
  ('Kui', 'KUI', 'active'),
  ('Kumaoni', 'KUM', 'active'),
  ('Kurukh / Oraon', 'KUR', 'active'),
  ('Kuvi', 'KUV', 'active'),
  ('Ladakhi', 'LAD', 'active'),
  ('Lepcha', 'LEP', 'active'),
  ('Limbu', 'LIM', 'active'),
  ('Lotha', 'LOT', 'active'),
  ('Magahi / Magadhi', 'MAG', 'active'),
  ('Maithili', 'mai', 'active'),
  ('Malayalam', 'ML', 'active'),
  ('Malto / Paharia', 'MAL', 'active'),
  ('Malvi', 'MAL', 'active'),
  ('Mandeali', 'MAN', 'active'),
  ('Manipuri (Meitei)', 'mni', 'active'),
  ('Mao', 'MAO', 'active'),
  ('Marathi', 'MR', 'active'),
  ('Marwari', 'MAR', 'active'),
  ('Mewari', 'MEW', 'active'),
  ('Mewati', 'MEW', 'active'),
  ('Mishmi', 'MIS', 'active'),
  ('Mizo (Lushai)', 'MIZ', 'active'),
  ('Monpa', 'MON', 'active'),
  ('Munda', 'MUN', 'active'),
  ('Mundari', 'MUN', 'active'),
  ('Nagpuri / Sadri', 'NAG', 'active'),
  ('Nepali', 'NE', 'active'),
  ('Nicobarese', 'NIC', 'active'),
  ('Nimadi', 'NIM', 'active'),
  ('Nishi / Nyishi', 'NIS', 'active'),
  ('Nocte', 'NOC', 'active'),
  ('Odia', 'OR', 'active'),
  ('Paite', 'PAI', 'active'),
  ('Phom', 'PHO', 'active'),
  ('Punjabi', 'PA', 'active'),
  ('Rabha', 'RAB', 'active'),
  ('Rajasthani', 'RAJ', 'active'),
  ('Rajbanshi / Kamtapuri', 'RAJ', 'active'),
  ('Rengma', 'REN', 'active'),
  ('Sangtam', 'SAN', 'active'),
  ('Sanskrit', 'SA', 'active'),
  ('Santali', 'sat', 'active'),
  ('Sherpa', 'SHE', 'active'),
  ('Sindhi', 'SD', 'active'),
  ('Sora', 'SOR', 'active'),
  ('Sumi / Sema', 'SUM', 'active'),
  ('Tagin', 'TAG', 'active'),
  ('Tamang', 'TAM', 'active'),
  ('Tamil', 'TA', 'active'),
  ('Tangkhul', 'TAN', 'active'),
  ('Tangsa', 'TAN', 'active'),
  ('Telugu', 'TE', 'active'),
  ('Thado / Kuki', 'THA', 'active'),
  ('Tiwa / Lalung', 'TIW', 'active'),
  ('Tulu', 'TUL', 'active'),
  ('Vaiphei', 'VAI', 'active'),
  ('Wagdi', 'WAG', 'active'),
  ('Wancho', 'WAN', 'active'),
  ('Yimkhiung', 'YIM', 'active'),
  ('Zeliang', 'ZEL', 'active'),
  ('Other', 'OTH', 'active')
ON CONFLICT (language) DO NOTHING;





