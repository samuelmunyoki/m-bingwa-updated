import React from "react";
import { UsersTable } from "./users-table";
const UsersMain = () => {
  return (
    <div className="flex flex-1 h-full !mb-2 overflow-hidden px-1.5 md:px-0">
      <div className="px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 flex flex-col flex-1 w-full gap-2 overflow-y-auto">
        <h2 className="text-lg text-neutral-600 font-medium">
          Users Management
        </h2>
        <div className="flex gap-2">
          <UsersTable />
        </div>
      </div>
    </div>
  );
};

export default UsersMain;
