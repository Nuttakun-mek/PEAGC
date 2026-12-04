-- =====================================================================
-- รับสมัครเรียน: page title and contact text belong to each project (cohort)
--
-- Staff set everything of a project in one place. The title and contact line on the public page
-- were one shared setting (hh69.settings) and are now columns of each cohort, copied from that
-- setting for the projects that exist when the columns are added (only then, so running this again
-- never overwrites a project's own text). hh69.settings stays as the text of the pages that have no
-- project ("ยังไม่เปิดรับสมัคร", unknown link). Additive: older code keeps working.
-- =====================================================================

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'hh69' and table_name = 'cohorts' and column_name = 'page_title'
  ) then
    return;
  end if;

  alter table hh69.cohorts
    add column page_title text not null default 'สมัครเรียนกอล์ฟ ชมรมกอล์ฟการไฟฟ้าส่วนภูมิภาค'
      check (length(btrim(page_title)) between 1 and 200),
    add column contact_text text not null default 'สอบถามเพิ่มเติม ติดต่อเลขานุการชมรมกอล์ฟ'
      check (length(contact_text) <= 1000);

  update hh69.cohorts c
     set page_title = s.page_title,
         contact_text = s.contact_text
    from hh69.settings s
   where s.id;
end $$;
