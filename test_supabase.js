require('dotenv').config();
const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;

if(!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error("Missing keys");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

async function test() {
  console.log("Testing Supabase connection...");
  const { data, error } = await supabase.from('users').select('*').limit(1);
  if(error) {
    console.error("Supabase Error:", error);
  } else {
    console.log("Supabase Data:", data);
  }
}

test();
