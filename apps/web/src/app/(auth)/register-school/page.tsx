'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  Globe2,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  ShieldCheck,
  User,
} from 'lucide-react';
import { apiFetch, ApiError } from '@/lib/api/client';
import { Input, Select } from '@/components/ui/input';
import { Button, buttonVariants } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';
import { OtpCodeInput } from '@/components/auth/otp-code-input';
import { useOtpTimer } from '@/components/auth/use-otp-timer';
import {
  PasswordChecklist,
  passwordProblem,
} from '@/components/auth/password-checklist';

const SCHOOL_TYPES = [
  'Basic School (Primary & JHS)',
  'Primary School Only',
  'Junior High School (JHS)',
  'Senior High School (SHS)',
  'TVET / Technical & Vocational',
  'Nursery / Preschool / Kindergarten',
  'International / Private School',
  'Combined Academy (K-12)',
  'Tertiary / College / University',
];

const COUNTRY_OPTIONS = [
  { value: 'Ghana', label: 'Ghana 🇬🇭' },
  { value: 'Nigeria', label: 'Nigeria 🇳🇬' },
  { value: 'Kenya', label: 'Kenya 🇰🇪' },
  { value: 'Ivory Coast', label: 'Ivory Coast 🇨🇮' },
  { value: 'Liberia', label: 'Liberia 🇱🇷' },
  { value: 'Sierra Leone', label: 'Sierra Leone 🇸🇱' },
  { value: 'Gambia', label: 'Gambia 🇬🇲' },
  { value: 'Togo', label: 'Togo 🇹🇬' },
  { value: 'Benin', label: 'Benin 🇧🇯' },
  { value: 'South Africa', label: 'South Africa 🇿🇦' },
  { value: 'United Kingdom', label: 'United Kingdom 🇬🇧' },
  { value: 'United States', label: 'United States 🇺🇸' },
  { value: 'Canada', label: 'Canada 🇨🇦' },
  { value: 'Australia', label: 'Australia 🇦🇺' },
  { value: '__CUSTOM__', label: 'Other Country (type manually)' },
];

const GHANA_REGIONS = [
  { value: 'Greater Accra', label: 'Greater Accra Region' },
  { value: 'Ashanti', label: 'Ashanti Region' },
  { value: 'Western', label: 'Western Region' },
  { value: 'Eastern', label: 'Eastern Region' },
  { value: 'Central', label: 'Central Region' },
  { value: 'Northern', label: 'Northern Region' },
  { value: 'Upper East', label: 'Upper East Region' },
  { value: 'Upper West', label: 'Upper West Region' },
  { value: 'Volta', label: 'Volta Region' },
  { value: 'Bono', label: 'Bono Region' },
  { value: 'Bono East', label: 'Bono East Region' },
  { value: 'Ahafo', label: 'Ahafo Region' },
  { value: 'Oti', label: 'Oti Region' },
  { value: 'Savannah', label: 'Savannah Region' },
  { value: 'North East', label: 'North East Region' },
  { value: 'Western North', label: 'Western North Region' },
  { value: '__CUSTOM__', label: 'Other Region / State (type manually)' },
];

const NIGERIA_REGIONS = [
  { value: 'Lagos', label: 'Lagos State' },
  { value: 'FCT Abuja', label: 'Federal Capital Territory (Abuja)' },
  { value: 'Kano', label: 'Kano State' },
  { value: 'Rivers', label: 'Rivers State' },
  { value: 'Oyo', label: 'Oyo State' },
  { value: 'Delta', label: 'Delta State' },
  { value: 'Kaduna', label: 'Kaduna State' },
  { value: 'Edo', label: 'Edo State' },
  { value: 'Enugu', label: 'Enugu State' },
  { value: 'Ogun', label: 'Ogun State' },
  { value: '__CUSTOM__', label: 'Other State (type manually)' },
];

const KENYA_REGIONS = [
  { value: 'Nairobi', label: 'Nairobi County' },
  { value: 'Mombasa', label: 'Mombasa County' },
  { value: 'Kisumu', label: 'Kisumu County' },
  { value: 'Nakuru', label: 'Nakuru County' },
  { value: 'Kiambu', label: 'Kiambu County' },
  { value: 'Uasin Gishu', label: 'Uasin Gishu County' },
  { value: '__CUSTOM__', label: 'Other County (type manually)' },
];

const GENERAL_REGIONS = [
  { value: 'Capital Region', label: 'Capital Region / Main State' },
  { value: 'Northern Region', label: 'Northern Region / State' },
  { value: 'Southern Region', label: 'Southern Region / State' },
  { value: 'Eastern Region', label: 'Eastern Region / State' },
  { value: 'Western Region', label: 'Western Region / State' },
  { value: 'Central Region', label: 'Central Region / State' },
  { value: '__CUSTOM__', label: 'Other Region / State (type manually)' },
];

const GHANA_TOWNS_BY_REGION: Record<string, { value: string; label: string }[]> = {
  'Greater Accra': [
    { value: 'Accra Metropolitan', label: 'Accra Metropolitan (Accra Central)' },
    { value: 'Okaikwei North', label: 'Okaikwei North (Achimota)' },
    { value: 'Ablekuma West', label: 'Ablekuma West (Dansoman)' },
    { value: 'Ayawaso Central', label: 'Ayawaso Central (Tesano)' },
    { value: 'Ayawaso West', label: 'Ayawaso West (East Legon)' },
    { value: 'Ayawaso North', label: 'Ayawaso North (Nima / Maamobi)' },
    { value: 'Klottey Korle', label: 'Klottey Korle (Osu / Ridge)' },
    { value: 'Tema Metropolitan', label: 'Tema Metropolitan (Tema)' },
    { value: 'La Nkwantanang', label: 'La Nkwantanang (Madina)' },
    { value: 'Ledzokuku', label: 'Ledzokuku (Spintex / Teshie)' },
    { value: 'Adenta Municipal', label: 'Adenta Municipal (Adenta)' },
    { value: 'Ga East', label: 'Ga East (Dome / Kwabenya)' },
    { value: 'Ga West', label: 'Ga West (Amasaman)' },
    { value: 'Ga South', label: 'Ga South (Weija / Gbawe)' },
    { value: 'Ga Central', label: 'Ga Central (Sowutuom)' },
    { value: 'Krowor', label: 'Krowor (Nungua)' },
    { value: 'Ablekuma Central', label: 'Ablekuma Central (Abossey Okai)' },
    { value: 'Ablekuma North', label: 'Ablekuma North (Darkuman)' },
    { value: 'Ashaiman Municipal', label: 'Ashaiman Municipal' },
    { value: 'Kpone Katamanso', label: 'Kpone Katamanso (Kpone)' },
    { value: 'Ningo Prampram', label: 'Ningo Prampram (Prampram)' },
    { value: 'Shai Osudoku', label: 'Shai Osudoku (Dodowa)' },
    { value: 'La Dade Kotopon', label: 'La Dade Kotopon (La / Cantonments)' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  Ashanti: [
    { value: 'Kumasi Metropolitan', label: 'Kumasi Metropolitan (Kumasi Central)' },
    { value: 'Asokwa Municipal', label: 'Asokwa Municipal' },
    { value: 'Suame Municipal', label: 'Suame Municipal' },
    { value: 'Oforikrom Municipal', label: 'Oforikrom Municipal' },
    { value: 'Kwadaso Municipal', label: 'Kwadaso Municipal' },
    { value: 'Old Tafo Municipal', label: 'Old Tafo Municipal' },
    { value: 'Asokore Mampong', label: 'Asokore Mampong Municipal' },
    { value: 'Ejisu Municipal', label: 'Ejisu Municipal' },
    { value: 'Obuasi Metropolitan', label: 'Obuasi Metropolitan (Obuasi)' },
    { value: 'Mampong Municipal', label: 'Mampong Municipal' },
    { value: 'Bekwai Municipal', label: 'Bekwai Municipal' },
    { value: 'Offinso Municipal', label: 'Offinso Municipal' },
    { value: 'Atwima Nwabiagya', label: 'Atwima Nwabiagya (Nkawie)' },
    { value: 'Atwima Kwanwoma', label: 'Atwima Kwanwoma (Foase)' },
    { value: 'Bosomtwe', label: 'Bosomtwe (Kuntanase)' },
    { value: 'Sekyere South', label: 'Sekyere South (Agona)' },
    { value: 'Juaben Municipal', label: 'Juaben Municipal' },
    { value: 'Ahafo Ano South', label: 'Ahafo Ano South (Mankranso)' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  Western: [
    { value: 'Sekondi-Takoradi', label: 'Sekondi-Takoradi Metropolitan' },
    { value: 'Effia-Kwesimintsim', label: 'Effia-Kwesimintsim Municipal' },
    { value: 'Tarkwa-Nsuaem', label: 'Tarkwa-Nsuaem Municipal (Tarkwa)' },
    { value: 'Prestea Huni-Valley', label: 'Prestea Huni-Valley Municipal' },
    { value: 'Nzema East', label: 'Nzema East Municipal (Axim)' },
    { value: 'Ellembelle', label: 'Ellembelle District (Nkroful)' },
    { value: 'Jomoro', label: 'Jomoro Municipal (Half Assini)' },
    { value: 'Ahanta West', label: 'Ahanta West Municipal (Agona Nkwanta)' },
    { value: 'Wassa East', label: 'Wassa East District (Daboase)' },
    { value: 'Wassa Amenfi West', label: 'Wassa Amenfi West (Asankragwa)' },
    { value: 'Wassa Amenfi East', label: 'Wassa Amenfi East (Wassa Akropong)' },
    { value: 'Wassa Amenfi Central', label: 'Wassa Amenfi Central (Mansopamen)' },
    { value: 'Mpohor', label: 'Mpohor District' },
    { value: 'Shama', label: 'Shama District' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  Eastern: [
    { value: 'Koforidua / New Juaben', label: 'New Juaben South (Koforidua)' },
    { value: 'New Juaben North', label: 'New Juaben North (Effiduase)' },
    { value: 'Akuapem North', label: 'Akuapem North (Akropong)' },
    { value: 'Akuapem South', label: 'Akuapem South (Aburi)' },
    { value: 'Nsawam Adoagyiri', label: 'Nsawam Adoagyiri Municipal' },
    { value: 'Suhum Municipal', label: 'Suhum Municipal' },
    { value: 'West Akim', label: 'West Akim Municipal (Asamankese)' },
    { value: 'Birim Central', label: 'Birim Central Municipal (Akim Oda)' },
    { value: 'Kwaebibirem', label: 'Kwaebibirem Municipal (Kade)' },
    { value: 'Lower Manya Krobo', label: 'Lower Manya Krobo (Krobo Odumase)' },
    { value: 'Yilo Krobo', label: 'Yilo Krobo (Somanya)' },
    { value: 'Kwahu West', label: 'Kwahu West Municipal (Nkawkaw)' },
    { value: 'Kwahu East', label: 'Kwahu East (Abetifi)' },
    { value: 'Kwahu South', label: 'Kwahu South (Mpraeso)' },
    { value: 'Abuakwa South', label: 'Abuakwa South (Kibi)' },
    { value: 'Abuakwa North', label: 'Abuakwa North (Kukurantumi)' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  Central: [
    { value: 'Cape Coast Metropolitan', label: 'Cape Coast Metropolitan' },
    { value: 'Awutu Senya East', label: 'Awutu Senya East (Kasoa)' },
    { value: 'Effutu Municipal', label: 'Effutu Municipal (Winneba)' },
    { value: 'Agona West', label: 'Agona West Municipal (Swedru)' },
    { value: 'Komenda-Edina-Eguafo-Abirem', label: 'KEEA Municipal (Elmina)' },
    { value: 'Mfantseman', label: 'Mfantseman Municipal (Saltpond)' },
    { value: 'Assin Fosu', label: 'Assin Fosu Municipal' },
    { value: 'Assin North', label: 'Assin North / South' },
    { value: 'Gomoa East / West / Central', label: 'Gomoa East / West / Central' },
    { value: 'Twifo Hemang Lower Denkyira', label: 'Twifo Hemang Lower Denkyira' },
    { value: 'Upper Denkyira East', label: 'Upper Denkyira East (Dunkwa-on-Offin)' },
    { value: 'Abura Asebu Kwamankese', label: 'Abura Asebu Kwamankese (Abura)' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  Northern: [
    { value: 'Tamale Metropolitan', label: 'Tamale Metropolitan' },
    { value: 'Sagnarigu Municipal', label: 'Sagnarigu Municipal' },
    { value: 'Yendi Municipal', label: 'Yendi Municipal' },
    { value: 'Savelugu Municipal', label: 'Savelugu Municipal' },
    { value: 'Nanton District', label: 'Nanton District' },
    { value: 'Tolon District', label: 'Tolon District' },
    { value: 'Kumbungu District', label: 'Kumbungu District' },
    { value: 'Karaga District', label: 'Karaga District' },
    { value: 'Gushegu Municipal', label: 'Gushegu Municipal' },
    { value: 'Tatale Sanguli', label: 'Tatale Sanguli District' },
    { value: 'Kpandai District', label: 'Kpandai District' },
    { value: 'Nanumba North', label: 'Nanumba North Municipal (Bimbilla)' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  'Upper East': [
    { value: 'Bolgatanga Municipal', label: 'Bolgatanga Municipal' },
    { value: 'Kassena Nankana', label: 'Kassena Nankana Municipal (Navrongo)' },
    { value: 'Bawku Municipal', label: 'Bawku Municipal' },
    { value: 'Builsa North', label: 'Builsa North Municipal (Sandema)' },
    { value: 'Builsa South', label: 'Builsa South District (Fumbisi)' },
    { value: 'Bongo District', label: 'Bongo District' },
    { value: 'Talensi District', label: 'Talensi District (Tongo)' },
    { value: 'Nabdam District', label: 'Nabdam District' },
    { value: 'Garu / Tempane', label: 'Garu / Tempane District' },
    { value: 'Pusiga District', label: 'Pusiga District' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  'Upper West': [
    { value: 'Wa Municipal', label: 'Wa Municipal' },
    { value: 'Lawra Municipal', label: 'Lawra Municipal' },
    { value: 'Jirapa Municipal', label: 'Jirapa Municipal' },
    { value: 'Nandom Municipal', label: 'Nandom Municipal' },
    { value: 'Sissala East', label: 'Sissala East Municipal (Tumu)' },
    { value: 'Sissala West', label: 'Sissala West District (Gwollu)' },
    { value: 'Lambussie Karni', label: 'Lambussie Karni District' },
    { value: 'Wa West', label: 'Wa West District (Wechiau)' },
    { value: 'Wa East', label: 'Wa East District (Funsi)' },
    { value: 'Daffiama Bussie Issa', label: 'Daffiama Bussie Issa District' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  Volta: [
    { value: 'Ho Municipal', label: 'Ho Municipal' },
    { value: 'Hohoe Municipal', label: 'Hohoe Municipal' },
    { value: 'Kpando Municipal', label: 'Kpando Municipal' },
    { value: 'Ketu South', label: 'Ketu South Municipal (Aflao / Denu)' },
    { value: 'Ketu North', label: 'Ketu North Municipal (Dzodze)' },
    { value: 'Keta Municipal', label: 'Keta Municipal' },
    { value: 'Anloga District', label: 'Anloga District' },
    { value: 'South Tongu', label: 'South Tongu District (Sogakope)' },
    { value: 'North Tongu', label: 'North Tongu District (Battor)' },
    { value: 'Central Tongu', label: 'Central Tongu District (Adidome)' },
    { value: 'Afadzato South', label: 'Afadzato South District (Ve Golokwati)' },
    { value: 'Akatsi South', label: 'Akatsi South District' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  Bono: [
    { value: 'Sunyani Municipal', label: 'Sunyani Municipal' },
    { value: 'Sunyani West', label: 'Sunyani West (Odumase)' },
    { value: 'Berekum East', label: 'Berekum East Municipal' },
    { value: 'Berekum West', label: 'Berekum West (Jinijini)' },
    { value: 'Dormaa Central', label: 'Dormaa Central Municipal (Dormaa Ahenkro)' },
    { value: 'Dormaa East / West', label: 'Dormaa East / West District' },
    { value: 'Wenchi Municipal', label: 'Wenchi Municipal' },
    { value: 'Jaman South', label: 'Jaman South Municipal (Drobo)' },
    { value: 'Jaman North', label: 'Jaman North District (Sampa)' },
    { value: 'Banda District', label: 'Banda District' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  'Bono East': [
    { value: 'Techiman Municipal', label: 'Techiman Municipal' },
    { value: 'Techiman North', label: 'Techiman North (Tuobodom)' },
    { value: 'Nkoranza South', label: 'Nkoranza South Municipal' },
    { value: 'Nkoranza North', label: 'Nkoranza North (Busunya)' },
    { value: 'Kintampo North', label: 'Kintampo North Municipal' },
    { value: 'Kintampo South', label: 'Kintampo South (Jema)' },
    { value: 'Atebubu-Amanten', label: 'Atebubu-Amanten Municipal' },
    { value: 'Pru East', label: 'Pru East District (Yeji)' },
    { value: 'Pru West', label: 'Pru West District (Prang)' },
    { value: 'Sene East / West', label: 'Sene East / West District' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  Ahafo: [
    { value: 'Asunafo North', label: 'Asunafo North Municipal (Goaso)' },
    { value: 'Asunafo South', label: 'Asunafo South District (Kukuom)' },
    { value: 'Asutifi North', label: 'Asutifi North District (Kenyasi)' },
    { value: 'Asutifi South', label: 'Asutifi South District (Hwidiem)' },
    { value: 'Tano North', label: 'Tano North Municipal (Duayaw Nkwanta)' },
    { value: 'Tano South', label: 'Tano South Municipal (Bechem)' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  Oti: [
    { value: 'Krachi East', label: 'Krachi East Municipal (Dambai)' },
    { value: 'Krachi West', label: 'Krachi West District (Kete Krachi)' },
    { value: 'Krachi Nchumuru', label: 'Krachi Nchumuru District (Chinderi)' },
    { value: 'Nkwanta South', label: 'Nkwanta South Municipal' },
    { value: 'Nkwanta North', label: 'Nkwanta North District (Kpetab)' },
    { value: 'Jasikan District', label: 'Jasikan District' },
    { value: 'Kadjebi District', label: 'Kadjebi District' },
    { value: 'Biakoye District', label: 'Biakoye District (Nkonya)' },
    { value: 'Guan District', label: 'Guan District (Likpe)' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  Savannah: [
    { value: 'West Gonja', label: 'West Gonja Municipal (Damongo)' },
    { value: 'East Gonja', label: 'East Gonja Municipal (Salaga)' },
    { value: 'Central Gonja', label: 'Central Gonja District (Buipe)' },
    { value: 'Bole District', label: 'Bole District' },
    { value: 'Sawla-Tuna-Kalba', label: 'Sawla-Tuna-Kalba District' },
    { value: 'North Gonja', label: 'North Gonja District (Daboya)' },
    { value: 'Northeast Gonja', label: 'Northeast Gonja District (Kpalbe)' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  'North East': [
    { value: 'East Mamprusi', label: 'East Mamprusi Municipal (Nalerigu / Gambaga)' },
    { value: 'West Mamprusi', label: 'West Mamprusi Municipal (Walewale)' },
    { value: 'Bunkpurugu Nakpanduri', label: 'Bunkpurugu Nakpanduri District' },
    { value: 'Yunyoo-Nasuan', label: 'Yunyoo-Nasuan District' },
    { value: 'Chereponi District', label: 'Chereponi District' },
    { value: 'Mamprugu Moagduri', label: 'Mamprugu Moagduri (Yagaba)' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  'Western North': [
    { value: 'Sefwi Wiawso', label: 'Sefwi Wiawso Municipal' },
    { value: 'Bibiani-Anhwiaso-Bekwai', label: 'Bibiani-Anhwiaso-Bekwai Municipal' },
    { value: 'Sefwi Akontombra', label: 'Sefwi Akontombra District' },
    { value: 'Juaboso District', label: 'Juaboso District' },
    { value: 'Bodi District', label: 'Bodi District' },
    { value: 'Bia East / West', label: 'Bia East / West (Sefwi Essam)' },
    { value: 'Suaman District', label: 'Suaman District (Dadaiso)' },
    { value: 'Aowin Municipal', label: 'Aowin Municipal (Enchi)' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
};

const NIGERIA_TOWNS_BY_STATE: Record<string, { value: string; label: string }[]> = {
  Lagos: [
    { value: 'Ikeja', label: 'Ikeja' },
    { value: 'Lagos Island', label: 'Lagos Island' },
    { value: 'Victoria Island', label: 'Victoria Island / Ikoyi' },
    { value: 'Lekki', label: 'Lekki / Eti-Osa' },
    { value: 'Surulere', label: 'Surulere' },
    { value: 'Yaba', label: 'Yaba / Mainland' },
    { value: 'Ikorodu', label: 'Ikorodu' },
    { value: 'Alimosho', label: 'Alimosho' },
    { value: 'Badagry', label: 'Badagry' },
    { value: 'Epe', label: 'Epe' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  'FCT Abuja': [
    { value: 'Abuja Municipal', label: 'Abuja Municipal (AMAC)' },
    { value: 'Gwagwalada', label: 'Gwagwalada' },
    { value: 'Bwari', label: 'Bwari' },
    { value: 'Kuje', label: 'Kuje' },
    { value: 'Kwali', label: 'Kwali' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  Kano: [
    { value: 'Kano Municipal', label: 'Kano Municipal' },
    { value: 'Dala', label: 'Dala' },
    { value: 'Fagge', label: 'Fagge' },
    { value: 'Nassarawa', label: 'Nassarawa' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  Rivers: [
    { value: 'Port Harcourt', label: 'Port Harcourt' },
    { value: 'Obio-Akpor', label: 'Obio-Akpor' },
    { value: 'Eleme', label: 'Eleme' },
    { value: 'Oyigbo', label: 'Oyigbo' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
};

const KENYA_TOWNS_BY_COUNTY: Record<string, { value: string; label: string }[]> = {
  Nairobi: [
    { value: 'Nairobi Central', label: 'Nairobi Central (CBD)' },
    { value: 'Westlands', label: 'Westlands' },
    { value: 'Kilimani', label: 'Kilimani / Kileleshwa' },
    { value: 'Kasarani', label: 'Kasarani' },
    { value: 'Embakasi', label: 'Embakasi' },
    { value: 'Langata', label: "Lang'ata" },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
  Mombasa: [
    { value: 'Mombasa Island', label: 'Mombasa Island' },
    { value: 'Nyali', label: 'Nyali' },
    { value: 'Likoni', label: 'Likoni' },
    { value: 'Kisauni', label: 'Kisauni' },
    { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
  ],
};

const GENERAL_TOWNS = [
  { value: 'Capital City', label: 'Capital / Primary City' },
  { value: 'Central Business District', label: 'Central Business District' },
  { value: 'Metropolitan Area', label: 'Metropolitan Area' },
  { value: 'North District', label: 'North District' },
  { value: 'South District', label: 'South District' },
  { value: 'East District', label: 'East District' },
  { value: 'West District', label: 'West District' },
  { value: '__CUSTOM__', label: 'Other Town / District (type manually)' },
];

const LOCALITIES_BY_REGION: Record<string, { value: string; label: string }[]> = {
  'Greater Accra': [
    { value: 'East Legon', label: 'East Legon' },
    { value: 'Spintex', label: 'Spintex Road' },
    { value: 'Airport Residential', label: 'Airport Residential Area' },
    { value: 'Roman Ridge', label: 'Roman Ridge' },
    { value: 'Cantonments', label: 'Cantonments' },
    { value: 'Dzorwulu', label: 'Dzorwulu' },
    { value: 'Labone', label: 'Labone' },
    { value: 'Dansoman', label: 'Dansoman' },
    { value: 'Madina', label: 'Madina' },
    { value: 'Adenta', label: 'Adenta' },
    { value: 'Haatso', label: 'Haatso' },
    { value: 'Dome', label: 'Dome' },
    { value: 'Lapaz', label: 'Lapaz' },
    { value: 'Kaneshie', label: 'Kaneshie' },
    { value: 'Achimota', label: 'Achimota' },
    { value: 'Sakumono', label: 'Sakumono' },
    { value: 'Tema Community 1-25', label: 'Tema Communities (1-25)' },
    { value: 'Amasaman', label: 'Amasaman' },
    { value: 'Weija / Gbawe', label: 'Weija / Gbawe' },
    { value: 'Nungua', label: 'Nungua' },
    { value: 'Teshie', label: 'Teshie' },
    { value: 'Prampram', label: 'Prampram' },
    { value: 'Dodowa', label: 'Dodowa' },
    { value: '__CUSTOM__', label: 'Other Locality (type manually)' },
  ],
  Ashanti: [
    { value: 'Adum', label: 'Adum (Kumasi Central)' },
    { value: 'Bantama', label: 'Bantama' },
    { value: 'Asafo', label: 'Asafo' },
    { value: 'Asokwa', label: 'Asokwa' },
    { value: 'Ayigya', label: 'Ayigya' },
    { value: 'KNUST Campus / Bomso', label: 'KNUST Campus / Bomso' },
    { value: 'Nhyiaeso', label: 'Nhyiaeso' },
    { value: 'Ahodwo', label: 'Ahodwo' },
    { value: 'Danyame', label: 'Danyame' },
    { value: 'Suame / Magazine', label: 'Suame / Magazine' },
    { value: 'Tafo', label: 'Tafo' },
    { value: 'Afrancho', label: 'Afrancho' },
    { value: 'Santasi', label: 'Santasi' },
    { value: 'Tanoso', label: 'Tanoso' },
    { value: 'Kwadaso', label: 'Kwadaso' },
    { value: 'Sofoline', label: 'Sofoline' },
    { value: 'Abuakwa', label: 'Abuakwa' },
    { value: 'Ejisu Town', label: 'Ejisu Town' },
    { value: 'Obuasi Central', label: 'Obuasi Central' },
    { value: 'Mampong Town', label: 'Mampong Town' },
    { value: '__CUSTOM__', label: 'Other Locality (type manually)' },
  ],
  Western: [
    { value: 'Takoradi Harbour Area', label: 'Takoradi Harbour Area' },
    { value: 'Market Circle', label: 'Market Circle (Takoradi)' },
    { value: 'Sekondi Central', label: 'Sekondi Central' },
    { value: 'Effia-Kuma', label: 'Effia-Kuma' },
    { value: 'Kwesimintsim', label: 'Kwesimintsim' },
    { value: 'Fijai', label: 'Fijai' },
    { value: 'Beach Road / Chapel Hill', label: 'Beach Road / Chapel Hill' },
    { value: 'Anaji', label: 'Anaji' },
    { value: 'Airport Ridge', label: 'Airport Ridge (Takoradi)' },
    { value: 'Kojokrom', label: 'Kojokrom' },
    { value: 'New Ridge', label: 'New Ridge' },
    { value: 'Kansaworondo', label: 'Kansaworondo' },
    { value: 'Agona Nkwanta', label: 'Agona Nkwanta' },
    { value: 'Tarkwa Central', label: 'Tarkwa Central' },
    { value: 'Prestea Town', label: 'Prestea Town' },
    { value: 'Axim Town', label: 'Axim Town' },
    { value: 'Half Assini', label: 'Half Assini' },
    { value: 'Nkroful', label: 'Nkroful' },
    { value: '__CUSTOM__', label: 'Other Locality (type manually)' },
  ],
  Eastern: [
    { value: 'Koforidua Central', label: 'Koforidua Central' },
    { value: 'Effiduase (Koforidua)', label: 'Effiduase (Koforidua)' },
    { value: 'Asokore', label: 'Asokore' },
    { value: 'Mile 50 / Mile 4', label: 'Mile 50 / Mile 4' },
    { value: 'Akropong Town', label: 'Akropong Town' },
    { value: 'Aburi Town', label: 'Aburi Town' },
    { value: 'Nsawam Town', label: 'Nsawam Town' },
    { value: 'Suhum Central', label: 'Suhum Central' },
    { value: 'Asamankese Town', label: 'Asamankese Town' },
    { value: 'Akim Oda Central', label: 'Akim Oda Central' },
    { value: 'Krobo Odumase', label: 'Krobo Odumase' },
    { value: 'Somanya Town', label: 'Somanya Town' },
    { value: 'Nkawkaw Central', label: 'Nkawkaw Central' },
    { value: 'Kibi Town', label: 'Kibi Town' },
    { value: '__CUSTOM__', label: 'Other Locality (type manually)' },
  ],
  Central: [
    { value: 'Cape Coast Central / Pedu', label: 'Cape Coast Central / Pedu' },
    { value: 'Kotokuraba', label: 'Kotokuraba (Cape Coast)' },
    { value: 'UCC Campus Area', label: 'UCC Campus Area / Kakumdo' },
    { value: 'Kasoa Central / Buduburam', label: 'Kasoa Central / Buduburam' },
    { value: 'Winneba Central / UEW', label: 'Winneba Central / UEW Area' },
    { value: 'Swedru Central', label: 'Swedru Central' },
    { value: 'Elmina Town', label: 'Elmina Town' },
    { value: 'Saltpond Town', label: 'Saltpond Town' },
    { value: 'Assin Fosu Town', label: 'Assin Fosu Town' },
    { value: 'Dunkwa Town', label: 'Dunkwa Town' },
    { value: '__CUSTOM__', label: 'Other Locality (type manually)' },
  ],
  Northern: [
    { value: 'Tamale Central', label: 'Tamale Central' },
    { value: 'Lamashegu', label: 'Lamashegu' },
    { value: 'Kalpohin', label: 'Kalpohin' },
    { value: 'Vittin', label: 'Vittin' },
    { value: 'Nyankpala / UDS Campus Area', label: 'Nyankpala / UDS Campus Area' },
    { value: 'Sagnarigu Town', label: 'Sagnarigu Town' },
    { value: 'Yendi Central', label: 'Yendi Central' },
    { value: 'Savelugu Town', label: 'Savelugu Town' },
    { value: 'Bimbilla Town', label: 'Bimbilla Town' },
    { value: '__CUSTOM__', label: 'Other Locality (type manually)' },
  ],
  'Upper East': [
    { value: 'Bolgatanga Central', label: 'Bolgatanga Central' },
    { value: 'Zuarungu', label: 'Zuarungu' },
    { value: 'Navrongo Central', label: 'Navrongo Central' },
    { value: 'Bawku Central', label: 'Bawku Central' },
    { value: 'Sandema Town', label: 'Sandema Town' },
    { value: 'Bongo Town', label: 'Bongo Town' },
    { value: '__CUSTOM__', label: 'Other Locality (type manually)' },
  ],
  'Upper West': [
    { value: 'Wa Central', label: 'Wa Central' },
    { value: 'Dondoli', label: 'Dondoli' },
    { value: 'Bamahu / UBIDS Campus Area', label: 'Bamahu / UBIDS Campus Area' },
    { value: 'Lawra Town', label: 'Lawra Town' },
    { value: 'Jirapa Town', label: 'Jirapa Town' },
    { value: 'Nandom Town', label: 'Nandom Town' },
    { value: 'Tumu Town', label: 'Tumu Town' },
    { value: '__CUSTOM__', label: 'Other Locality (type manually)' },
  ],
  Volta: [
    { value: 'Ho Central', label: 'Ho Central' },
    { value: 'Ho Bankoe / Dome', label: 'Ho Bankoe / Dome' },
    { value: 'UHAS Campus Area', label: 'UHAS Campus Area (Ho)' },
    { value: 'Hohoe Central', label: 'Hohoe Central' },
    { value: 'Kpando Town', label: 'Kpando Town' },
    { value: 'Aflao Border Area / Denu', label: 'Aflao Border Area / Denu' },
    { value: 'Dzodze Town', label: 'Dzodze Town' },
    { value: 'Keta Town', label: 'Keta Town' },
    { value: 'Sogakope Town', label: 'Sogakope Town' },
    { value: '__CUSTOM__', label: 'Other Locality (type manually)' },
  ],
  Bono: [
    { value: 'Sunyani Central', label: 'Sunyani Central' },
    { value: 'Fiapre / UENR Area', label: 'Fiapre / UENR Area' },
    { value: 'Abesim', label: 'Abesim' },
    { value: 'Odumase', label: 'Odumase' },
    { value: 'Berekum Central', label: 'Berekum Central' },
    { value: 'Dormaa Ahenkro Central', label: 'Dormaa Ahenkro Central' },
    { value: 'Wenchi Town', label: 'Wenchi Town' },
    { value: '__CUSTOM__', label: 'Other Locality (type manually)' },
  ],
  'Bono East': [
    { value: 'Techiman Central', label: 'Techiman Central' },
    { value: 'Tuobodom', label: 'Tuobodom' },
    { value: 'Nkoranza Town', label: 'Nkoranza Town' },
    { value: 'Kintampo Town', label: 'Kintampo Town' },
    { value: 'Atebubu Town', label: 'Atebubu Town' },
    { value: 'Yeji Town', label: 'Yeji Town' },
    { value: '__CUSTOM__', label: 'Other Locality (type manually)' },
  ],
  Ahafo: [
    { value: 'Goaso Central', label: 'Goaso Central' },
    { value: 'Kukuom', label: 'Kukuom' },
    { value: 'Kenyasi / Newmont Area', label: 'Kenyasi / Newmont Area' },
    { value: 'Hwidiem', label: 'Hwidiem' },
    { value: 'Duayaw Nkwanta', label: 'Duayaw Nkwanta' },
    { value: 'Bechem Town', label: 'Bechem Town' },
    { value: '__CUSTOM__', label: 'Other Locality (type manually)' },
  ],
  Oti: [
    { value: 'Dambai Central', label: 'Dambai Central' },
    { value: 'Kete Krachi', label: 'Kete Krachi' },
    { value: 'Nkwanta Town', label: 'Nkwanta Town' },
    { value: 'Jasikan Town', label: 'Jasikan Town' },
    { value: 'Kadjebi Town', label: 'Kadjebi Town' },
    { value: 'Likpe', label: 'Likpe' },
    { value: '__CUSTOM__', label: 'Other Locality (type manually)' },
  ],
  Savannah: [
    { value: 'Damongo Central', label: 'Damongo Central' },
    { value: 'Salaga Town', label: 'Salaga Town' },
    { value: 'Buipe Town', label: 'Buipe Town' },
    { value: 'Bole Town', label: 'Bole Town' },
    { value: 'Sawla Town', label: 'Sawla Town' },
    { value: '__CUSTOM__', label: 'Other Locality (type manually)' },
  ],
  'North East': [
    { value: 'Nalerigu Central', label: 'Nalerigu Central' },
    { value: 'Gambaga Town', label: 'Gambaga Town' },
    { value: 'Walewale Central', label: 'Walewale Central' },
    { value: 'Bunkpurugu Town', label: 'Bunkpurugu Town' },
    { value: 'Chereponi Town', label: 'Chereponi Town' },
    { value: '__CUSTOM__', label: 'Other Locality (type manually)' },
  ],
  'Western North': [
    { value: 'Sefwi Wiawso Central', label: 'Sefwi Wiawso Central' },
    { value: 'Bibiani Central', label: 'Bibiani Central' },
    { value: 'Akontombra', label: 'Akontombra' },
    { value: 'Juaboso Town', label: 'Juaboso Town' },
    { value: 'Sefwi Essam', label: 'Sefwi Essam' },
    { value: 'Enchi Town', label: 'Enchi Town' },
    { value: '__CUSTOM__', label: 'Other Locality (type manually)' },
  ],
};

const GENERAL_LOCALITIES = [
  { value: 'Central Area', label: 'Central Area' },
  { value: 'Commercial District', label: 'Commercial District' },
  { value: 'Main Residential Area', label: 'Main Residential Area' },
  { value: 'Campus Area', label: 'Campus / Educational Area' },
  { value: 'Industrial Zone', label: 'Industrial Zone' },
  { value: 'Township Area', label: 'Township / Suburb' },
  { value: '__CUSTOM__', label: 'Other Locality (type manually)' },
];

const STEP_META = [
  { title: 'School details', caption: 'Tell us about your school and where it is located.' },
  { title: 'Administrator', caption: 'Create the first administrator account for this school.' },
  { title: 'Review', caption: 'Check the details before creating the workspace.' },
];

type FormState = {
  school: {
    name: string;
    type: string;
    country: string;
    customCountry: string;
    region: string;
    customRegion: string;
    city: string;
    customCity: string;
    district: string;
    customDistrict: string;
    address: string;
    phone: string;
    email: string;
    brandName: string;
    smsSenderId: string;
  };
  admin: {
    fullName: string;
    email: string;
    password: string;
    confirmPassword: string;
  };
  consentToTerms: boolean;
};

type RegistrationResult = {
  success: true;
  message: string;
  requiresVerification: boolean;
  emailSent: boolean;
  emailDelivery: 'sent' | 'pending' | 'failed' | 'skipped';
  verificationCodeLength: number;
  verificationExpiresInSeconds: number;
  school: {
    id: string;
    name: string;
    code: string;
    slug: string;
    email: string;
    status: string;
  };
  administrator: {
    id: string;
    fullName: string;
    firstName: string;
    lastName: string;
    email: string;
    role: 'SCHOOL_ADMIN';
    accountState: string;
  };
};

const INITIAL_FORM: FormState = {
  school: {
    name: '',
    type: 'Basic School (Primary & JHS)',
    country: 'Ghana',
    customCountry: '',
    region: '',
    customRegion: '',
    city: '',
    customCity: '',
    district: '',
    customDistrict: '',
    address: '',
    phone: '',
    email: '',
    brandName: '',
    smsSenderId: '',
  },
  admin: {
    fullName: '',
    email: '',
    password: '',
    confirmPassword: '',
  },
  consentToTerms: false,
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function RegisterSchoolPage() {
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [showContactDetails, setShowContactDetails] = useState(false);
  const [result, setResult] = useState<RegistrationResult | null>(null);
  const [verificationCode, setVerificationCode] = useState('');
  const [verificationError, setVerificationError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [verified, setVerified] = useState(false);
  const [duplicateEmailError, setDuplicateEmailError] = useState<string | null>(null);
  const otpTimer = useOtpTimer();

  const progress = Math.round((step / STEP_META.length) * 100);

  // Helper to sort options alphabetically with __CUSTOM__ at the end
  const sortOptions = useCallback(<T extends { value: string; label: string }>(options: T[]): T[] => {
    const customOption = options.find((opt) => opt.value === '__CUSTOM__');
    const regularOptions = options.filter((opt) => opt.value !== '__CUSTOM__');

    const sorted = [...regularOptions].sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }),
    );

    if (customOption) {
      return [...sorted, customOption];
    }
    return sorted;
  }, []);

  // Dynamic Region Options depending on selected country
  const regionOptions = useMemo(() => {
    let raw: { value: string; label: string }[] = GENERAL_REGIONS;
    if (form.school.country === 'Ghana') raw = GHANA_REGIONS;
    else if (form.school.country === 'Nigeria') raw = NIGERIA_REGIONS;
    else if (form.school.country === 'Kenya') raw = KENYA_REGIONS;
    return sortOptions(raw);
  }, [form.school.country, sortOptions]);

  // Dynamic City Options depending on selected country/region
  const cityOptions = useMemo(() => {
    if (!form.school.region) return [];
    if (form.school.country === 'Ghana') {
      const regionTowns = GHANA_TOWNS_BY_REGION[form.school.region];
      if (regionTowns && regionTowns.length > 0) return sortOptions(regionTowns);
      return sortOptions(GENERAL_TOWNS);
    }
    if (form.school.country === 'Nigeria') {
      const stateTowns = NIGERIA_TOWNS_BY_STATE[form.school.region];
      if (stateTowns && stateTowns.length > 0) return sortOptions(stateTowns);
      return sortOptions(GENERAL_TOWNS);
    }
    if (form.school.country === 'Kenya') {
      const countyTowns = KENYA_TOWNS_BY_COUNTY[form.school.region];
      if (countyTowns && countyTowns.length > 0) return sortOptions(countyTowns);
      return sortOptions(GENERAL_TOWNS);
    }
    return sortOptions(GENERAL_TOWNS);
  }, [form.school.country, form.school.region, sortOptions]);

  // Dynamic Locality Options depending on selected country/region
  const localityOptions = useMemo(() => {
    if (!form.school.region) return [];
    if (form.school.country === 'Ghana') {
      const regionLocalities = LOCALITIES_BY_REGION[form.school.region];
      if (regionLocalities && regionLocalities.length > 0) return sortOptions(regionLocalities);
      return sortOptions(GENERAL_LOCALITIES);
    }
    return sortOptions(GENERAL_LOCALITIES);
  }, [form.school.country, form.school.region, sortOptions]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
  }, [step, result]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const email = new URLSearchParams(window.location.search).get('email')?.trim();
    if (!email || !EMAIL_PATTERN.test(email)) return;
    setForm((current) =>
      current.admin.email
        ? current
        : { ...current, admin: { ...current.admin, email } },
    );
  }, []);

  const updateSchool = (field: keyof FormState['school'], value: string) => {
    setForm((current) => {
      const updatedSchool = { ...current.school, [field]: value };

      if (field === 'country') {
        updatedSchool.region = '';
        updatedSchool.customRegion = '';
        updatedSchool.city = '';
        updatedSchool.customCity = '';
        updatedSchool.district = '';
        updatedSchool.customDistrict = '';
      } else if (field === 'region') {
        updatedSchool.city = '';
        updatedSchool.customCity = '';
        updatedSchool.district = '';
        updatedSchool.customDistrict = '';
        if (value !== '__CUSTOM__') {
          updatedSchool.customRegion = '';
        }
      }

      return {
        ...current,
        school: updatedSchool,
      };
    });
    setErrors((current) => ({
      ...current,
      [field]: '',
      ...(field === 'region' || field === 'country' ? { city: '' } : {}),
    }));
    setApiError('');
  };

  const updateAdmin = (field: keyof FormState['admin'], value: string) => {
    setForm((current) => ({
      ...current,
      admin: { ...current.admin, [field]: value },
    }));
    setErrors((current) => ({ ...current, [field]: '' }));
    setApiError('');
    if (field === 'email') setDuplicateEmailError(null);
  };

  const getResolvedSchoolDetails = () => {
    const finalCountry =
      form.school.country === '__CUSTOM__' ? form.school.customCountry.trim() : form.school.country;
    const finalRegion =
      form.school.region === '__CUSTOM__' ? form.school.customRegion.trim() : form.school.region;
    const finalCity =
      form.school.city === '__CUSTOM__' ? form.school.customCity.trim() : form.school.city;
    const finalDistrict =
      form.school.district === '__CUSTOM__' ? form.school.customDistrict.trim() : form.school.district;

    return {
      country: finalCountry,
      region: finalRegion,
      city: finalCity,
      district: finalDistrict,
    };
  };

  const validateSchool = () => {
    const next: Record<string, string> = {};
    if (!form.school.name.trim()) next.name = 'Enter the school name.';
    if (!form.school.type) next.type = 'Select a school type.';

    if (form.school.country === '__CUSTOM__' && !form.school.customCountry.trim()) {
      next.country = 'Specify your country name.';
    } else if (!form.school.country) {
      next.country = 'Select a country.';
    }

    if (form.school.region === '__CUSTOM__' && !form.school.customRegion.trim()) {
      next.region = 'Specify your region or state.';
    } else if (!form.school.region) {
      next.region = 'Select a region or state.';
    }

    if (form.school.city === '__CUSTOM__' && !form.school.customCity.trim()) {
      next.city = 'Specify your town or district.';
    } else if (!form.school.city) {
      next.city = 'Select a town or district.';
    }

    if (form.school.district === '__CUSTOM__' && !form.school.customDistrict.trim()) {
      next.district = 'Specify your locality.';
    }

    if (form.school.email.trim() && !EMAIL_PATTERN.test(form.school.email.trim())) {
      next.email = 'Enter a valid school email address.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const validateAdmin = () => {
    const next: Record<string, string> = {};
    if (!form.admin.fullName.trim()) next.fullName = 'Enter the administrator full name.';
    if (!EMAIL_PATTERN.test(form.admin.email.trim())) {
      next.adminEmail = 'Enter a valid email address.';
    }
    const problem = passwordProblem(form.admin.password);
    if (problem) next.password = problem;
    if (!form.admin.confirmPassword) {
      next.confirmPassword = 'Confirm the administrator password.';
    } else if (form.admin.password !== form.admin.confirmPassword) {
      next.confirmPassword = 'Passwords do not match.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const goNext = () => {
    if (step === 1 && !validateSchool()) return;
    if (step === 2 && !validateAdmin()) return;
    setApiError('');
    setStep((current) => Math.min(3, current + 1));
  };

  const goBack = () => {
    setApiError('');
    setStep((current) => Math.max(1, current - 1));
  };

  const showApiError = (message: string) => {
    setApiError(message);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const submit = async () => {
    if (loading) return;
    if (!validateSchool() || !validateAdmin()) {
      setStep(1);
      return;
    }
    if (!form.consentToTerms) {
      showApiError('Accept the Terms of Service and Privacy Policy to continue.');
      return;
    }

    setLoading(true);
    setApiError('');
    try {
      const { country, region, city, district } = getResolvedSchoolDetails();

      const response = await apiFetch('/auth/school/register', {
        method: 'POST',
        body: JSON.stringify({
          school: {
            name: form.school.name.trim(),
            type: form.school.type,
            country: country.trim(),
            region: region.trim(),
            city: city.trim(),
            district: district.trim() || undefined,
            address: form.school.address.trim() || undefined,
            phone: form.school.phone.trim() || undefined,
            email: form.school.email.trim() || undefined,
            brandName: form.school.brandName.trim() || undefined,
            smsSenderId: form.school.smsSenderId.trim().toUpperCase() || undefined,
          },
          admin: {
            fullName: form.admin.fullName.trim().replace(/\s+/g, ' '),
            email: form.admin.email.trim().toLowerCase(),
            password: form.admin.password,
          },
          consentToTerms: true,
        }),
      });

      setResult(response as RegistrationResult);
      setVerificationCode('');
      setVerificationError('');
      setVerified(false);
      otpTimer.reset();
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 409) {
          setDuplicateEmailError(error.message);
          setApiError('');
          setStep(2);
        } else {
          showApiError(error.message);
        }
      } else {
        showApiError('We could not create the school workspace. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const verifyCode = async (codeOverride?: string) => {
    if (!result || verifying) return;
    const code = codeOverride ?? verificationCode;
    if (code.length !== result.verificationCodeLength) {
      setVerificationError(`Enter the ${result.verificationCodeLength}-digit code from your email.`);
      return;
    }

    setVerifying(true);
    setVerificationError('');
    try {
      await apiFetch('/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({
          email: result.administrator.email,
          code,
        }),
      });
      setVerified(true);
      // Auto-progress: redirect to dashboard after successful verification
      if (typeof window !== 'undefined') {
        window.location.href = '/dashboard';
      }
    } catch (error) {
      setVerificationError(
        error instanceof ApiError
          ? error.message
          : 'We could not verify that code. Please try again.',
      );
    } finally {
      setVerifying(false);
    }
  };

  const resendCode = async () => {
    if (!result || resending) return;
    setResending(true);
    setVerificationError('');
    try {
      await apiFetch('/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email: result.administrator.email }),
      });
      setVerificationCode('');
      otpTimer.reset();
    } catch (error) {
      setVerificationError(
        error instanceof ApiError
          ? error.message
          : 'We could not resend the code. Please try again.',
      );
    } finally {
      setResending(false);
    }
  };

  if (result) {
    const needsCode = result.requiresVerification && !verified;

    return (
      <div className="space-y-6">
        {needsCode ? (
          <>
            <div className="flex flex-col items-center text-center">
              <span className="flex h-16 w-16 items-center justify-center rounded-lg border border-sage-300 bg-sage-100 text-forest-800 shadow-xs">
                <KeyRound className="h-7 w-7" />
              </span>
              <p className="mt-5 text-[11px] font-bold uppercase tracking-wide text-terracotta-600">
                One last step
              </p>
              <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-charcoal-950">
                Enter your 5-digit code
              </h1>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-warm-600">
                We sent a short code to{' '}
                <span className="font-bold text-charcoal-900">{result.administrator.email}</span>.
                Enter it below to verify the administrator and finish setup.
              </p>
            </div>

            {result.emailDelivery !== 'sent' && (
              <Alert
                type={result.emailDelivery === 'failed' ? 'warning' : 'info'}
                title={
                  result.emailDelivery === 'pending'
                    ? 'Your code is on the way'
                    : 'We could not confirm email delivery'
                }
              >
                {result.emailDelivery === 'pending'
                  ? 'The code is still being sent. Give it a moment, then request a new code if it does not arrive.'
                  : 'Request a new code below. If delivery keeps failing, contact support.'}
              </Alert>
            )}

            <div className="rounded-surface border border-warm-200 bg-ivory-100 p-5 sm:p-6">
              <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-warm-200 bg-card px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-warm-500">
                    Code sent to
                  </p>
                  <p className="truncate text-sm font-bold text-charcoal-900">
                    {result.administrator.email}
                  </p>
                </div>
                <Mail className="h-4 w-4 shrink-0 text-forest-700" />
              </div>

              <OtpCodeInput
                value={verificationCode}
                onChange={(value) => {
                  setVerificationCode(value);
                  setVerificationError('');
                }}
                onComplete={(code) => {
                  setVerificationCode(code);
                  setVerificationError('');
                  void verifyCode(code);
                }}
                length={result.verificationCodeLength || 5}
                disabled={verifying}
                autoFocus
                error={verificationError}
                hint={`Enter the ${result.verificationCodeLength || 5}-digit code from your email. It expires in 5 minutes.`}
              />

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-warm-200 pt-4">
                <span
                  className={`text-xs font-medium ${
                    otpTimer.expired ? 'text-danger-600' : 'text-warm-600'
                  }`}
                  aria-live="polite"
                >
                  {otpTimer.expired
                    ? 'Code expired'
                    : `Expires in ${otpTimer.formattedExpiry}`}
                </span>
                <button
                  type="button"
                  onClick={resendCode}
                  disabled={resending || !otpTimer.canResend}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest-800 transition-colors hover:text-terracotta-600 disabled:cursor-not-allowed disabled:text-warm-400"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${resending ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  {resending
                    ? 'Sending'
                    : otpTimer.canResend
                      ? 'Send a new code'
                      : `Resend in ${otpTimer.resendIn}s`}
                </button>
              </div>
            </div>

            <Button
              type="button"
              onClick={() => void verifyCode()}
              isLoading={verifying}
              size="lg"
              disabled={otpTimer.expired}
              className="w-full"
              rightIcon={<ArrowRight className="h-4 w-4" aria-hidden="true" />}
            >
              Verify and finish
            </Button>

            <div className="flex items-start gap-3 rounded-xl border border-sage-200 bg-sage-50 p-3.5 text-left">
              <ShieldCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-forest-700"
                aria-hidden="true"
              />
              <p className="text-xs font-medium leading-relaxed text-forest-900">
                The code is single-use and expires after 5 minutes. After verification, every
                sign-in also uses a fresh 5-digit email code.
              </p>
            </div>

            <div className="rounded-xl border border-warm-200 bg-ivory-100 px-4 py-3 text-center">
              <p className="text-[11px] font-bold uppercase tracking-wide text-warm-500">
                {result.school.name} · {result.school.code}
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="flex flex-col items-center text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-xl border border-success-200 bg-success-50 text-success-600">
                <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
              </span>
              <p className="mt-4 text-[11px] font-bold uppercase tracking-wide text-success-700">
                Registration submitted
              </p>
              <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-charcoal-950">
                Your workspace is pending review
              </h1>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-warm-600">
                {result.administrator.email} is verified. Platform operations will review the
                school before activation. You can sign in meanwhile with your password and a
                fresh 5-digit code.
              </p>
            </div>

            <div className="rounded-surface border border-warm-200 bg-ivory-100 p-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-warm-500">
                    School workspace
                  </p>
                  <p className="mt-1 text-lg font-semibold text-forest-900">{result.school.name}</p>
                  <p className="mt-1 text-xs font-semibold text-warm-600">
                    Code {result.school.code} · {result.school.status.toLowerCase()}
                  </p>
                </div>
                <span className="rounded-full border border-sage-300 bg-sage-100 px-3 py-1 text-[11px] font-semibold text-forest-800">
                  School administrator
                </span>
              </div>
              <dl className="mt-5 grid gap-4 border-t border-warm-200 pt-4 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wide text-warm-500">
                    Administrator
                  </dt>
                  <dd className="mt-1 font-semibold text-charcoal-900">
                    {result.administrator.fullName}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wide text-warm-500">
                    Sign-in email
                  </dt>
                  <dd className="mt-1 break-all font-semibold text-charcoal-900">
                    {result.administrator.email}
                  </dd>
                </div>
              </dl>
            </div>

            <Alert type="info" title="Verification complete">
              Your administrator email is verified. School activation is a separate platform
              review step, and every sign-in will ask for a fresh 5-digit email code.
            </Alert>

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <Link
                href="/login"
                className={buttonVariants({ variant: 'primary', size: 'md', fullWidth: true })}
              >
                Go to sign in
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/"
                className={buttonVariants({ variant: 'outline', size: 'md', fullWidth: true })}
              >
                Back to home
              </Link>
            </div>
          </>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-forest-700">
            Step {step} of {STEP_META.length}
          </p>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-charcoal-950">
            {STEP_META[step - 1].title}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-warm-600">
            {STEP_META[step - 1].caption}
          </p>
          <p className="mt-2 text-xs font-medium text-warm-500">
            About 2 minutes · Fields marked <span className="font-semibold text-danger-600">*</span> are required
          </p>
        </div>

        <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-warm-200">
          <div
            className="h-full rounded-full bg-forest-700 transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>

        <ol className="mt-3 grid grid-cols-3 gap-2" aria-label="Registration progress">
          {STEP_META.map((item, index) => {
            const number = index + 1;
            const active = number === step;
            const complete = number < step;
            return (
              <li
                key={item.title}
                className={`flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide ${
                  active ? 'text-forest-800' : complete ? 'text-success-700' : 'text-warm-400'
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] ${
                    complete
                      ? 'border-success-300 bg-success-50 text-success-700'
                      : active
                        ? 'border-forest-300 bg-sage-100 text-forest-800'
                        : 'border-warm-200 bg-warm-50 text-warm-400'
                  }`}
                >
                  {complete ? <CheckCircle2 className="h-3 w-3" /> : number}
                </span>
                <span className="hidden truncate sm:block">{item.title}</span>
              </li>
            );
          })}
        </ol>
      </div>

      {apiError && (
        <Alert type="error" title="Could not create the workspace">
          {apiError}
        </Alert>
      )}

      {duplicateEmailError && (
        <div
          role="alert"
          className="rounded-surface border border-danger-200 bg-danger-50 p-5"
        >
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-danger-100 text-danger-600">
              <AlertCircle className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-base font-semibold text-danger-800">
                This email address is already registered
              </h3>
              <p className="mt-1 text-sm leading-relaxed text-danger-700">
                {duplicateEmailError}
              </p>
            </div>
          </div>
          <div className="mt-4 space-y-2.5">
            <Button
              variant="primary"
              size="md"
              className="w-full"
              onClick={() => {
                setDuplicateEmailError(null);
                window.location.href = '/login';
              }}
            >
              Sign in to your existing account
            </Button>
            <Button
              variant="outline"
              size="md"
              className="w-full"
              onClick={() => {
                setDuplicateEmailError(null);
                window.location.href = '/forgot-password';
              }}
            >
              Reset your password
            </Button>
          </div>
        </div>
      )}

      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (step < 3) {
            goNext();
          } else {
            void submit();
          }
        }}
        className="space-y-5"
      >
        {step === 1 && (
          <div className="space-y-4">
            <Input
              label="School name"
              required
              value={form.school.name}
              onChange={(event) => updateSchool('name', event.target.value)}
              placeholder="e.g. Accra Model Academy"
              leftIcon={<Building2 className="h-4 w-4" />}
              error={errors.name}
              autoComplete="organization"
            />

            <Select
              label="School type"
              required
              value={form.school.type}
              onChange={(event) => updateSchool('type', event.target.value)}
              options={SCHOOL_TYPES.map((type) => ({ value: type, label: type }))}
              searchable
              error={errors.type}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Select
                  label="Country"
                  required
                  value={form.school.country}
                  onChange={(event) => updateSchool('country', event.target.value)}
                  options={COUNTRY_OPTIONS}
                  leftIcon={<Globe2 className="h-4 w-4" />}
                  searchable
                  error={errors.country}
                />
                {form.school.country === '__CUSTOM__' && (
                  <Input
                    aria-label="Country name"
                    required
                    placeholder="Enter country name..."
                    value={form.school.customCountry}
                    onChange={(event) => updateSchool('customCountry', event.target.value)}
                    error={errors.country}
                  />
                )}
              </div>

              <div className="space-y-1.5">
                <Select
                  label="Region / State"
                  required
                  value={form.school.region}
                  onChange={(event) => updateSchool('region', event.target.value)}
                  options={regionOptions}
                  leftIcon={<MapPin className="h-4 w-4" />}
                  searchable
                  placeholder="Select region / state..."
                  error={errors.region}
                />
                {form.school.region === '__CUSTOM__' && (
                  <Input
                    aria-label="Region or state name"
                    required
                    placeholder="Enter region/state name..."
                    value={form.school.customRegion}
                    onChange={(event) => updateSchool('customRegion', event.target.value)}
                    error={errors.region}
                  />
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Select
                label="Town / District"
                required
                value={form.school.city}
                onChange={(event) => updateSchool('city', event.target.value)}
                options={cityOptions}
                leftIcon={<MapPin className="h-4 w-4" />}
                searchable
                placeholder={form.school.region ? 'Select town or district...' : 'Select region first...'}
                disabled={!form.school.region}
                error={errors.city}
              />
              {form.school.city === '__CUSTOM__' && (
                <Input
                  aria-label="Town or district name"
                  required
                  placeholder="Enter town/district name..."
                  value={form.school.customCity}
                  onChange={(event) => updateSchool('customCity', event.target.value)}
                  error={errors.city}
                />
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowContactDetails((current) => !current)}
              aria-expanded={showContactDetails}
              aria-controls="school-contact-details"
              className="flex w-full items-center justify-between rounded-xl border border-dashed border-warm-300 bg-ivory-100 px-4 py-3 text-left transition-colors hover:border-forest-300 hover:bg-sage-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40"
            >
              <span>
                <span className="block text-xs font-semibold text-charcoal-900">
                  Contact and address details
                </span>
                <span className="mt-0.5 block text-[11px] font-medium text-warm-500">
                  Optional - add these to complete your school profile.
                </span>
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-warm-500 transition-transform ${
                  showContactDetails ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {showContactDetails && (
              <div
                id="school-contact-details"
                className="space-y-4 rounded-lg border border-warm-200 bg-warm-50 p-4 animate-in fade-in slide-in-from-top-1 duration-200"
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Select
                      label="Locality (optional)"
                      value={form.school.district}
                      onChange={(event) => updateSchool('district', event.target.value)}
                      options={localityOptions}
                      searchable
                      placeholder={form.school.region ? 'Select locality...' : 'Select region first...'}
                      disabled={!form.school.region}
                    />
                    {form.school.district === '__CUSTOM__' && (
                      <Input
                        placeholder="Enter custom locality..."
                        value={form.school.customDistrict}
                        onChange={(event) => updateSchool('customDistrict', event.target.value)}
                      />
                    )}
                  </div>

                  <Input
                    label="School phone (optional)"
                    value={form.school.phone}
                    onChange={(event) => updateSchool('phone', event.target.value)}
                    placeholder="+233 20 000 0000"
                    leftIcon={<Phone className="h-4 w-4" />}
                    autoComplete="tel"
                  />
                </div>

                <Input
                  label="Street address (optional)"
                  value={form.school.address}
                  onChange={(event) => updateSchool('address', event.target.value)}
                  placeholder="e.g. 12 Independence Avenue"
                  autoComplete="street-address"
                />

                <Input
                  label="School email (optional)"
                  type="email"
                  value={form.school.email}
                  onChange={(event) => updateSchool('email', event.target.value)}
                  placeholder="office@school.edu.gh"
                  leftIcon={<Mail className="h-4 w-4" />}
                  error={errors.email}
                  helperText="Used for school-wide notices, not for signing in."
                  autoComplete="email"
                />

                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    label="Preferred brand name (optional)"
                    value={form.school.brandName}
                    onChange={(event) => updateSchool('brandName', event.target.value)}
                    placeholder={form.school.name || 'Greenwood International School'}
                    helperText="Shown to recipients on SMS and email instead of the full legal name."
                  />
                  <Input
                    label="Requested SMS sender ID (optional)"
                    value={form.school.smsSenderId}
                    onChange={(event) =>
                      updateSchool('smsSenderId', event.target.value.toUpperCase())
                    }
                    placeholder="GREENWOOD"
                    maxLength={11}
                    helperText="3-11 letters or digits. The platform approves it before any SMS is sent under it."
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <Alert type="info" title="This account becomes the school administrator">
              You will be the school administrator for this workspace only. Platform
              administration is never granted through public registration.
            </Alert>

            <Input
              label="Full name"
              required
              value={form.admin.fullName}
              onChange={(event) => updateAdmin('fullName', event.target.value)}
              placeholder="e.g. Ama Mensah"
              leftIcon={<User className="h-4 w-4" />}
              error={errors.fullName}
              autoComplete="name"
            />

            <Input
              label="Email address"
              type="email"
              required
              value={form.admin.email}
              onChange={(event) => updateAdmin('email', event.target.value)}
              placeholder="you@school.edu.gh"
              leftIcon={<Mail className="h-4 w-4" />}
              error={errors.adminEmail}
              autoComplete="email"
            />

            <div className="space-y-2">
              <Input
                label="Password"
                type={showPassword ? 'text' : 'password'}
                required
                value={form.admin.password}
                onChange={(event) => updateAdmin('password', event.target.value)}
                placeholder="At least 12 characters"
                leftIcon={<Lock className="h-4 w-4" />}
                rightIcon={
                  <button
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-warm-600 transition-colors hover:bg-ivory-100 hover:text-forest-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                }
                error={errors.password}
                autoComplete="new-password"
              />
              <PasswordChecklist value={form.admin.password} />
            </div>

            <Input
              label="Confirm password"
              type={showConfirm ? 'text' : 'password'}
              required
              value={form.admin.confirmPassword}
              onChange={(event) => updateAdmin('confirmPassword', event.target.value)}
              placeholder="Repeat the password"
              leftIcon={<Lock className="h-4 w-4" />}
              rightIcon={
                <button
                  type="button"
                  onClick={() => setShowConfirm((current) => !current)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-warm-600 transition-colors hover:bg-ivory-100 hover:text-forest-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40"
                  aria-label={showConfirm ? 'Hide password confirmation' : 'Show password confirmation'}
                >
                  {showConfirm ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              }
              error={errors.confirmPassword}
              autoComplete="new-password"
            />
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="rounded-surface border border-warm-200 bg-ivory-100 p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-base font-semibold text-forest-900">
                  <Building2 className="h-4 w-4 text-forest-700" aria-hidden="true" />
                  School
                </h2>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="rounded-md px-1.5 py-0.5 text-xs font-semibold text-forest-800 underline decoration-warm-300 underline-offset-2 transition-colors hover:text-terracotta-600 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40"
                >
                  Edit school details
                </button>
              </div>
              {(() => {
                const resolved = getResolvedSchoolDetails();
                return (
                  <dl className="mt-3 grid gap-x-5 gap-y-3 text-sm sm:grid-cols-2">
                    <Summary label="Name" value={form.school.name} />
                    <Summary label="Type" value={form.school.type} />
                    <Summary label="Country" value={resolved.country || 'Ghana'} />
                    <Summary label="Region / State" value={resolved.region || 'Not provided'} />
                    <Summary label="Town / District" value={resolved.city || 'Not provided'} />
                    <Summary label="Locality" value={resolved.district || 'Not provided'} />
                    <Summary label="Phone" value={form.school.phone || 'Not provided'} />
                    <Summary label="School email" value={form.school.email || 'Not provided'} />
                    <Summary
                      label="Address"
                      value={form.school.address || 'Not provided'}
                      className="sm:col-span-2"
                    />
                  </dl>
                );
              })()}
            </div>

            <div className="rounded-surface border border-warm-200 bg-ivory-100 p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-base font-semibold text-forest-900">
                  <User className="h-4 w-4 text-forest-700" aria-hidden="true" />
                  Administrator
                </h2>
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="rounded-md px-1.5 py-0.5 text-xs font-semibold text-forest-800 underline decoration-warm-300 underline-offset-2 transition-colors hover:text-terracotta-600 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40"
                >
                  Edit administrator
                </button>
              </div>
              <dl className="mt-3 grid gap-x-5 gap-y-3 text-sm sm:grid-cols-2">
                <Summary label="Full name" value={form.admin.fullName} />
                <Summary label="Email" value={form.admin.email} />
                <Summary label="Role" value="School administrator" />
                <Summary label="Workspace" value="New school workspace" />
              </dl>
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-warm-200 bg-card p-4 text-sm">
              <input
                type="checkbox"
                checked={form.consentToTerms}
                onChange={(event) => {
                  setForm((current) => ({
                    ...current,
                    consentToTerms: event.target.checked,
                  }));
                  setApiError('');
                }}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-warm-300 accent-forest-800"
              />
              <span className="text-xs font-medium leading-relaxed text-warm-700">
                I confirm these details are correct and accept SchooMA&apos;s{' '}
                <Link href="/terms" className="font-bold text-forest-800 underline underline-offset-2">
                  Terms of Service
                </Link>{' '}
                and{' '}
                <Link href="/privacy" className="font-bold text-forest-800 underline underline-offset-2">
                  Privacy Policy
                </Link>
                .
              </span>
            </label>

            <Alert type="info" title="What happens next">
              We create the workspace, then email a 5-digit code to the administrator. The
              code expires in 5 minutes and is the only verification step.
            </Alert>
          </div>
        )}

        <div className="flex flex-col-reverse gap-2.5 border-t border-warm-200 pt-5 sm:flex-row sm:items-center sm:justify-between">
          {step > 1 ? (
            <Button
              type="button"
              variant="ghost"
              onClick={goBack}
              leftIcon={<ArrowLeft className="h-4 w-4" />}
              disabled={loading}
            >
              Back
            </Button>
          ) : (
            <Link
              href="/login"
              className="rounded-md text-xs font-semibold text-forest-800 transition-colors hover:text-terracotta-600 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-forest-600/40"
            >
              Already have an account? Sign in
            </Link>
          )}

          <Button
            type="button"
            onClick={() => {
              if (step < 3) {
                goNext();
              } else {
                void submit();
              }
            }}
            isLoading={loading}
            rightIcon={step < 3 ? <ArrowRight className="h-4 w-4" /> : undefined}
            className="sm:min-w-40"
          >
            {step < 3 ? 'Continue' : loading ? 'Creating workspace' : 'Create workspace'}
          </Button>
        </div>
      </form>
    </div>
  );
}

function Summary({
  label,
  value,
  className = '',
}: {
  label: string;
  value: string;
  className?: string;
}) {
  return (
    <div className={className}>
      <dt className="text-[11px] font-bold uppercase tracking-wide text-warm-500">
        {label}
      </dt>
      <dd className="mt-0.5 break-words font-semibold text-charcoal-900">{value}</dd>
    </div>
  );
}

